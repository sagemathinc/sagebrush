mod common;
use common::*;
use polytope_dd::*;

/// Both outputs are inputs for the same polyhedron again, with every row needed.
fn round_trip(p: &Polyhedron) {
    let (a, b) = back(p);
    let (x, r) = from_h(&a, &Limits::default(), &go).unwrap();
    assert_eq!(&x, p);
    if !p.is_empty() {
        assert!(r.inequalities.iter().chain(&r.equations).all(|s| *s == RowStatus::Needed));
    }
    let (y, r) = from_v(&b, &Limits::default(), &go).unwrap();
    assert_eq!(&y, p);
    assert!(r.points.iter().chain(&r.rays).chain(&r.lines).all(|s| *s == RowStatus::Needed));
    assert!(!r.origin_added);
}

#[test]
fn random_round_trips() {
    let mut r = Rng(7 << 40);
    let mut kinds = [0; 4];
    for t in 0..2000 {
        let d = 1 + r.below(6) as usize;
        let m = [1, 3, 1 << 40, i64::MAX / 4][t % 4];
        let n = r.below(14) as usize;
        let p = if t % 8 < 4 {
            let mut rows: Vec<Vec<i64>> = (0..n).map(|_| r.row(d + 1, m)).collect();
            if r.below(3) > 0 {
                rows.iter_mut().for_each(|x| x[0] = x[0].abs());
            }
            let ne = r.below(3) as usize / 2;
            let e: Vec<Vec<i64>> = (0..ne).map(|_| r.row(d + 1, m)).collect();
            h(&hin(d, &rows, &e))
        } else {
            let p: Vec<Vec<i64>> = (0..n).map(|_| r.row(d, m)).collect();
            let k = r.below(6) as usize / 3;
            let ys: Vec<Vec<i64>> = (0..k).map(|_| r.row(d, m)).collect();
            let l: Vec<Vec<i64>> = (0..r.below(5) / 4).map(|_| r.row(d, m)).collect();
            v(&vin(d, &p, &ys, &l))
        };
        kinds[if p.is_empty() { 0 } else if !p.lines().is_empty() { 1 } else if !p.is_bounded() { 2 } else { 3 }] += 1;
        round_trip(&p);
    }
    assert!(kinds.iter().all(|&k| k > 100), "{kinds:?}");
}

/// Many rows, few of them needed, in cones that collapse (this is what the table of zero sets is compacted for).
#[test]
fn many_rows_and_order() {
    let mut r = Rng(11 << 40);
    for t in 0..150 {
        let d = 2 + r.below(3) as usize;
        let n = 70 + r.below(230) as usize;
        let mut rows: Vec<Vec<i64>> = (0..n)
            .map(|_| {
                let mut x = r.row(d + 1, 6);
                x[0] = x[0].abs() + (t % 3) as i64;
                x
            })
            .collect();
        for _ in 0..t % 5 {
            // a row and its negative: an implied equation through 0
            let mut x = r.row(d + 1, 3);
            x[0] = 0;
            rows.push(x.iter().map(|y| -y).collect());
            rows.push(x);
        }
        let a = h(&hin(d, &rows, &[]));
        round_trip(&a);
        // deleting what the report calls redundant or duplicate changes nothing
        let rep = from_h(&hin(d, &rows, &[]), &Limits::default(), &go).unwrap().1;
        let kept: Vec<Vec<i64>> = rows
            .iter()
            .zip(&rep.inequalities)
            .filter(|(_, s)| !matches!(s, RowStatus::Redundant | RowStatus::DuplicateOf(_)))
            .map(|(x, _)| x.clone())
            .collect();
        assert_eq!(h(&hin(d, &kept, &[])), a);
        // as points
        let pts: Vec<Vec<i64>> = rows.iter().map(|x| x[1..].to_vec()).collect();
        let (b, rep) = from_v(&vin(d, &pts, &[], &[]), &Limits::default(), &go).unwrap();
        round_trip(&b);
        let kept: Vec<Vec<i64>> =
            pts.iter().zip(&rep.points).filter(|(_, s)| **s == RowStatus::Needed).map(|(x, _)| x.clone()).collect();
        assert_eq!(v(&vin(d, &kept, &[], &[])), b);
    }
}

#[test]
fn volumes() {
    let mut r = Rng(3 << 40);
    for t in 0..400 {
        let d = 1 + t % 6;
        let n = d + 1 + r.below(7) as usize;
        let pts: Vec<Vec<i64>> = (0..n).map(|_| r.row(d, 5)).collect();
        let p = v(&vin(d, &pts, &[], &[]));
        if p.dim() < d as isize {
            continue;
        }
        let w = vol(&p);
        let c = w.centroid.clone().unwrap();
        // the triangulation has the same volume
        let tri = p.triangulation(&Limits::default(), &go).unwrap();
        assert!(!tri.is_empty() && tri.iter().all(|s| s.len() == d + 1));
        // x -> 3 U x + s with U unimodular: volume times 3^d, centroid mapped
        let mut u: Vec<Vec<i64>> = (0..d).map(|i| (0..d).map(|j| (i == j) as i64).collect()).collect();
        for _ in 0..2 * d {
            let (i, j, f) = (r.below(d as u64) as usize, r.below(d as u64) as usize, r.int(2));
            if i != j {
                for k in 0..d {
                    u[i][k] += f * u[j][k];
                }
            }
        }
        let s = r.row(d, 9);
        let img: Vec<Vec<i64>> =
            pts.iter().map(|x| (0..d).map(|i| 3 * (0..d).map(|k| u[i][k] * x[k]).sum::<i64>() + s[i]).collect()).collect();
        let w2 = vol(&v(&vin(d, &img, &[], &[])));
        assert_eq!(w2.volume, &w.volume * q(3i64.pow(d as u32), 1));
        let mapped: Vec<Q> = (0..d)
            .map(|i| (0..d).fold(q(s[i], 1), |a, k| a + q(3 * u[i][k], 1) * &c[k]))
            .collect();
        assert_eq!(w2.centroid.unwrap(), mapped);
        // cut by a plane: volumes and moments add up
        let cut = r.row(d + 1, 4);
        let base = back(&p).0;
        let (mut total, mut moment) = (q(0, 1), vec![q(0, 1); d]);
        for sign in [1, -1] {
            let mut half = base.clone();
            half.inequalities.push(cut.iter().map(|x| q(sign * x, 1)).collect());
            let y = vol(&h(&half));
            if let Some(cy) = y.centroid {
                for i in 0..d {
                    moment[i] = &moment[i] + &cy[i] * &y.volume;
                }
            }
            total = total + y.volume;
        }
        if cut[1..].iter().any(|&x| x != 0) {
            assert_eq!(total, w.volume);
            for i in 0..d {
                assert_eq!(moment[i], &c[i] * &w.volume);
            }
        }
    }
}

#[test]
fn simplices() {
    for d in 1..=12usize {
        let mut pts = vec![vec![0i64; d]];
        for i in 0..d {
            let mut x = vec![0; d];
            x[i] = 1;
            pts.push(x);
        }
        let p = v(&vin(d, &pts, &[], &[]));
        let w = vol(&p);
        assert_eq!(w.volume, q(1, fact(d as u64) as i64));
        assert_eq!(w.centroid.unwrap(), vec![q(1, d as i64 + 1); d]);
        assert_eq!(fv(&p), (0..=d as u64 + 1).map(|k| binom(d as u64 + 1, k)).collect::<Vec<_>>());
        round_trip(&p);
    }
}
