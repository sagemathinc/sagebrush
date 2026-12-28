//! A triangulation, a tree or gradients made again from their numbers give the same results, to the last bit.
use scattered::*;

const GO: Stop = &|| false;

fn points<const D: usize>(n: usize, seed: u64, grid: f64) -> Vec<[f64; D]> {
    let mut s = seed;
    (0..n).map(|_| std::array::from_fn(|_| {
        s = s.wrapping_mul(0x9e37_79b9_7f4a_7c15).wrapping_add(1);
        let u = ((s ^ (s >> 31)) >> 11) as f64 / (1u64 << 53) as f64;
        // (whole coordinates give coincident and cocircular points)
        if grid > 0.0 { (u * grid).floor() - grid / 2.0 } else { u - 0.5 }
    })).collect()
}

fn bits(v: &[f64]) -> Vec<u64> {
    v.iter().map(|x| x.to_bits()).collect()
}

#[test]
fn made_again_the_results_are_the_same() {
    let rim = Outside { rule: Rule::Fill(-1.0), tol: SCIPY_TOL };
    let opt = Options::default();
    for (n, seed, grid) in [(3, 5, 0.0), (300, 1, 0.0), (300, 2, 12.0), (2000, 3, 20.0), (17, 4, 0.0)] {
        let (p, q) = (points::<2>(n, seed, grid), points::<2>(500, seed + 9, grid));
        let mut v = points::<2>(n, seed + 5, 0.0);
        let v = v.as_flattened_mut();
        if n > 100 {
            v[40] = f64::NAN;
        }
        let f = Interp2::new(&p, v, 2, &opt, GO).unwrap();
        let k = Interp2::triangulate(&p, &opt, GO).unwrap();
        let h = Interp2::from_kept(k, &p, v, 2, &opt, GO).unwrap();
        assert_eq!((f.cells(), f.neighbours(), f.representatives()), (h.cells(), h.neighbours(), h.representatives()));
        assert_eq!(bits(&f.linear(&q, &rim, GO).unwrap()), bits(&h.linear(&q, &rim, GO).unwrap()));
        let (g, e) = (f.gradients(1e-6, 400, GO).unwrap(), h.gradients(1e-6, 400, GO).unwrap());
        assert_eq!(bits(&g.parts()), bits(&e.parts()));
        let e = Gradients::from_parts(&g.parts());
        assert_eq!(bits(&f.cubic(&g, &q, &rim, GO).unwrap()), bits(&h.cubic(&e, &q, &rim, GO).unwrap()));
        let (a, t) = (Nearest2::new(&p, v, 2, &opt, GO).unwrap(), Nearest2::tree(&p, &opt, GO).unwrap());
        let b = Nearest2::from_kept(t, &p, v, 2, &opt, GO).unwrap();
        assert_eq!(a.indices(&q, GO).unwrap(), b.indices(&q, GO).unwrap());

        let (p, q) = (points::<3>(n + 5, seed, grid), points::<3>(500, seed + 9, grid));
        let v: Vec<f64> = p.iter().map(|p| p[0] * p[1] - p[2]).collect();
        let f = Interp3::new(&p, &v, 1, &opt, GO).unwrap();
        let h = Interp3::from_kept(Interp3::triangulate(&p, &opt, GO).unwrap(), &p, &v, 1, &opt, GO).unwrap();
        assert_eq!(bits(&f.linear(&q, &rim, GO).unwrap()), bits(&h.linear(&q, &rim, GO).unwrap()));
        let b = Nearest3::from_kept(Nearest3::tree(&p, &opt, GO).unwrap(), &p, &v, 1, &opt, GO).unwrap();
        assert_eq!(Nearest3::new(&p, &v, 1, &opt, GO).unwrap().indices(&q, GO).unwrap(), b.indices(&q, GO).unwrap());
    }
}

#[test]
fn numbers_of_others_are_an_error_and_no_panic() {
    let (p, opt) = (points::<2>(50, 1, 0.0), Options::default());
    let v = vec![0.0; 50];
    let k = Interp2::triangulate(&p, &opt, GO).unwrap();
    let bad = |f: &dyn Fn(&mut Kept<3>)| {
        let mut k = k.clone();
        f(&mut k);
        matches!(Interp2::from_kept(k, &p, &v, 1, &opt, GO), Err(Error::Internal(_)))
    };
    assert!(bad(&|k| k.vertex[3] = 50) && bad(&|k| k.vertex.truncate(49)) && bad(&|k| k.vertex.fill(7)));
    assert!(bad(&|k| k.cells[0][1] = u32::MAX) && bad(&|k| k.across[2][0] = 1 << 20) && bad(&|k| k.across.truncate(3)) && bad(&|k| k.finite = 0));
    let t = Nearest2::tree(&p, &opt, GO).unwrap();
    for f in [|t: &mut KeptTree| t.order[0] = 50, |t: &mut KeptTree| t.cut.truncate(1), |t: &mut KeptTree| t.axis[0] = 2] {
        let mut t = t.clone();
        f(&mut t);
        assert!(matches!(Nearest2::from_kept(t, &p, &v, 1, &opt, GO), Err(Error::Internal(_))));
    }
    assert!(Interp2::from_kept(k, &p, &v, 1, &Options { rescale: true, ..opt }, GO).is_err());
}

#[test]
fn room_taken_at_once() {
    let p = points::<2>(1000, 1, 0.0);
    let make = |max_cells| Interp2::triangulate(&p, &Options { max_cells, at_once: true, ..Options::default() }, GO);
    assert_eq!(make(3000).unwrap(), Interp2::triangulate(&p, &Options::default(), GO).unwrap());
    assert_eq!(make(1997).unwrap_err(), Error::TooLarge);
    assert_eq!(make(3).unwrap_err(), Error::TooLarge);
}
