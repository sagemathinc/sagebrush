//! No panic and no hang on junk; n = 0; cancelling at any moment.
use sagebrush_la_banded::*;
use std::cell::Cell;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    /// ordinary numbers, zeros, extremes, now and then NaN or infinity
    fn x(&mut self) -> f64 {
        match self.below(60) {
            0..=7 => 0.0,
            8 => f64::MAX,
            9 => 5e-324,
            10 => -1e-310,
            11 => 1e200,
            12 => [f64::NAN, f64::INFINITY][self.below(2)] * ((self.below(3) == 0) as u8 as f64).max(1.0),
            13..=20 => 1.0,
            21..=26 => -1.0,
            _ => (self.next() as f64 / u64::MAX as f64 - 0.5) * 8.0,
        }
    }
    fn v(&mut self, n: usize) -> Vec<f64> {
        let clean = self.below(4) > 0;
        (0..n)
            .map(|_| {
                let x = self.x();
                if clean && !x.is_finite() { 2.0 } else { x }
            })
            .collect()
    }
    /// mostly the right length
    fn len(&mut self, n: usize) -> usize {
        if self.below(40) == 0 { self.below(n + 3) } else { n }
    }
}

fn use_all(a: &dyn LinOp, f: Result<Box<dyn Factor>>, r: &mut Rng, c: Cancel) -> Option<Error> {
    let f = match f {
        Ok(f) => f,
        Err(e) => return Some(e),
    };
    for t in [Trans::No, Trans::Yes] {
        let k = r.below(3);
        let len = r.len(k * a.order());
        let mut b = r.v(len);
        let b2 = b.clone();
        match f.solve(&mut b, t, c) {
            Ok(()) => assert!(b.iter().all(|v| v.is_finite())),
            Err(Error::Cancelled) => return Some(Error::Cancelled),
            Err(_) => {}
        }
        match solve_refined(a, &*f, &b2, t, c) {
            Ok(x) => assert!(x.x.iter().all(|v| v.is_finite())),
            Err(Error::Cancelled) => return Some(Error::Cancelled),
            Err(_) => {}
        }
    }
    match rcond(a, &*f, r.below(2) == 1, c) {
        Ok(v) => assert!((0.0..=1.0).contains(&v)),
        Err(e) => return Some(e),
    }
    None
}

fn bx<T: Factor + 'static>(x: Result<T>) -> Result<Box<dyn Factor>> {
    x.map(|f| Box::new(f) as Box<dyn Factor>)
}

/// One random call of kind `k`.
fn one(k: usize, r: &mut Rng, c: Cancel) -> Option<Error> {
    let n = r.below(7);
    let m = n.max(1) - 1;
    macro_rules! ok {
        ($e:expr) => {
            match $e {
                Ok(v) => v,
                Err(e) => return Some(e),
            }
        };
    }
    match k {
        0 => {
            let (kl, ku, rows) = (r.below(9), r.below(9), r.below(7));
            let len = r.len((kl + ku + 1) * n);
            let v = r.v(len);
            let view = ok!(MatView::row_major(&v, kl + ku + 1, n));
            let a = ok!(BandMatrix::from_lapack(rows, n, kl, ku, &view, Unused::Ignore));
            let b = ok!(a.mul(&ok!(a.transpose()), c));
            let _ = (b.norm(Norm::Frobenius), a.norm(Norm::One), a.matvec(&r.v(n), Trans::No));
            use_all(&a, bx(BandLu::new(&a, c)), r, c)
        }
        1 => {
            let (l, d, u) = (r.len(m), r.len(n), r.len(m));
            let a = ok!(Tridiag::new(r.v(l), r.v(d), r.v(u)));
            if let Err(e) = tridiag_inverse_band(&a, c) {
                if e == Error::Cancelled {
                    return Some(e);
                }
            }
            use_all(&a, bx(TriLu::new(a.clone(), c)), r, c)
        }
        2 => {
            let a = ok!(Tridiag::new(r.v(m), r.v(n), r.v(m)));
            use_all(&a, bx(Thomas::new(a.clone(), c)), r, c)
        }
        3 | 4 => {
            let (d, e) = (r.v(n), r.v(m));
            let a = ok!(Tridiag::symmetric(d.clone(), e.clone()));
            let x = eigenvalues_in(&d, &e, r.x(), r.x(), c);
            if x == Err(Error::Cancelled) {
                return Some(Error::Cancelled);
            }
            use_all(&a, if k == 3 { bx(SpdTri::new(d, e, c)) } else { bx(SymTriLdl::new(d, e, c)) }, r, c)
        }
        5 => {
            let (kl, ku) = (r.below(9), r.below(9));
            let len = r.len(n * (kl + ku + 1));
            let a = ok!(CyclicBand::new(n, kl, ku, r.v(len)));
            let how = [CyclicMethod::Folded, CyclicMethod::Bordered][r.below(2)];
            use_all(&a, bx(CyclicLu::new(&a, how, c)), r, c)
        }
        6 => {
            let (p, w) = (r.below(4), r.below(3));
            let v = r.v((2 * w + 1) * n);
            let view = ok!(MatView::row_major(&v, 2 * w + 1, n));
            let b = ok!(BandMatrix::from_lapack(n, n, w, w, &view, Unused::Ignore));
            let (e, f) = (r.v(n * p), r.v(n * p));
            if let Ok(l) = LowRankLu::new(b.clone(), p, e.clone(), f.clone(), c) {
                let _ = l.solve_refined(&r.v(2 * n), Trans::Yes, c);
            }
            let a = ok!(BorderedMatrix::new(b, p, e, f, r.v(p * p)));
            use_all(&a, bx(BorderedLu::new(&a, c)), r, c)
        }
        7 | 8 => {
            let (b, cyc) = (r.below(4), k == 8);
            let len = n * b * b;
            let (mut l, d, mut u) = (r.v(len), r.v(len), r.v(len));
            if !cyc && n > 0 {
                l[..b * b].fill(0.0);
                u[len - b * b..].fill(0.0);
            }
            let a = ok!(BlockTri::new(n, b, l, d, u, cyc));
            use_all(&a, if cyc { bx(BlockCyclicLu::new(&a, c)) } else { bx(BlockTriLu::new(&a, c)) }, r, c)
        }
        9 => {
            let v = (0..r.below(4))
                .map(|_| {
                    let (nrows, ncols) = (r.below(4), r.below(5));
                    let shift = r.below(ncols + 1);
                    AbdBlock { nrows, ncols, shift, data: r.v(nrows * ncols) }
                })
                .collect();
            let a = ok!(AbdMatrix::new(v));
            use_all(&a, bx(AbdLu::new(&a, c)), r, c)
        }
        10 => {
            let w = r.below(8);
            let v = r.v((w + 1) * n);
            let view = ok!(MatView::row_major(&v, w + 1, n));
            let a = ok!(SymBand::from_lapack(n, w, &view, Uplo::Upper, Unused::Ignore));
            if let Ok(f) = BandChol::new(&a, c) {
                let _ = (f.logdet(), f.trace_inverse(c));
            }
            use_all(&a, bx(BandChol::new(&a, c)), r, c)
        }
        11 => {
            let s = r.below(4);
            let (mut l, mut d, mut u, mut b) = (r.v(m * s), r.v(n * s), r.v(m * s), r.v(n * s));
            batch_solve(n, s, &mut l, &mut d, &mut u, &mut b, c).err()
        }
        _ => {
            let mut off: Vec<isize> = (0..r.below(4)).map(|_| r.below(12) as isize - 6).collect();
            if let (0, Some(o)) = (r.below(9), off.first_mut()) {
                *o = [isize::MIN, isize::MAX][r.below(2)];
            }
            let (rows, len) = (r.below(6), r.below(9));
            let v = r.v(off.len() * len);
            let view = ok!(MatView::row_major(&v, off.len(), len));
            let _ = BandMatrix::from_dia(rows, n, &off, &view, Unused::MustBeZero);
            let a = ok!(BandMatrix::from_dia(rows, n, &off, &view, Unused::Ignore));
            let _ = (a.to_dia(&[isize::MIN, isize::MAX]), a.to_matlab(&[isize::MIN, isize::MAX, 0]));
            let view = ok!(MatView::col_major(&v, len, off.len()));
            BandMatrix::from_matlab(rows, n, &off, &view, Unused::Ignore).err()
        }
    }
}

#[test]
fn junk_and_cancel() {
    let mut r = Rng(0x9E3779B97F4A7C15);
    let mut solved = [0usize; 13];
    for i in 0..60_000 {
        let k = i % 13;
        let start = Rng(r.next() | 1);
        let asked = Cell::new(0u32);
        let count = || {
            asked.set(asked.get() + 1);
            false
        };
        solved[k] += one(k, &mut Rng(start.0), &count).is_none() as usize;
        // the same call, stopped at one of the moments it asks
        if asked.get() > 0 && i % 4 == 0 {
            let stop = (i as u32 / 4) % asked.get() + 1;
            let n = Cell::new(0u32);
            let cancel = || {
                n.set(n.get() + 1);
                n.get() >= stop
            };
            one(k, &mut Rng(start.0), &cancel);
        }
    }
    assert!(solved.iter().all(|s| *s > 300), "{solved:?}");
}

#[test]
fn cancelled_everywhere() {
    let stop: Cancel = &|| true;
    let go: Cancel = &no_cancel;
    let t = Tridiag::symmetric(vec![4.0; 5], vec![1.0; 4]).unwrap();
    let mut b = BandMatrix::zeros(5, 5, 0, 0).unwrap();
    (0..5).for_each(|i| b.set(i, i, 1.0).unwrap());
    let cy = CyclicBand::tridiagonal(&[1.0; 5], &[4.0; 5], &[1.0; 5]).unwrap();
    let s = SymBand::from_lapack(5, 0, &MatView::row_major(&[1.0; 5], 1, 5).unwrap(), Uplo::Lower, Unused::Ignore).unwrap();
    let bt = BlockTri::new(3, 1, vec![0., 1., 1.], vec![4.0; 3], vec![1., 1., 0.], false).unwrap();
    let ab = AbdMatrix::new(vec![AbdBlock { nrows: 1, ncols: 1, shift: 1, data: vec![2.0] }]).unwrap();
    let ar = BorderedMatrix::arrow(&[1.0; 3], 1, vec![1.0; 3], vec![1.0; 3], vec![9.0]).unwrap();
    let c = Some(Error::Cancelled);
    assert_eq!(BandLu::new(&b, stop).err(), c);
    assert_eq!(b.mul(&b, stop).err(), c);
    assert_eq!(TriLu::new(t.clone(), stop).err(), c);
    assert_eq!(Thomas::new(t.clone(), stop).err(), c);
    assert_eq!(ToeplitzTri::new(5, 1., 4., 1., stop).err(), c);
    assert_eq!(SpdTri::new(vec![1.0; 2], vec![0.0], stop).err(), c);
    assert_eq!(SymTriLdl::new(vec![1.0; 2], vec![0.0], stop).err(), c);
    assert_eq!(tridiag_inverse_band(&t, stop).err(), c);
    assert_eq!(BandChol::new(&s, stop).err(), c);
    assert_eq!(CyclicLu::new(&cy, CyclicMethod::Folded, stop).err(), c);
    assert_eq!(CyclicLu::new(&cy, CyclicMethod::Bordered, stop).err(), c);
    assert_eq!(BorderedLu::new(&ar, stop).err(), c);
    assert_eq!(BlockTriLu::new(&bt, stop).err(), c);
    assert_eq!(BlockCyclicLu::new(&bt, stop).err(), c);
    assert_eq!(AbdLu::new(&ab, stop).err(), c);
    assert_eq!(eigenvalues_in(&[1.0; 2], &[1.0], -1., 1., stop).err(), c);
    assert_eq!(sturm_count(&[1.0; 2], &[1.0], 1., stop).err(), c);
    assert_eq!(batch_solve(2, 1, &mut [1.], &mut [4.; 2], &mut [1.], &mut [1.; 2], stop).err(), c);
    assert_eq!(BandChol::new(&s, go).unwrap().inverse_band(stop).err(), c);
    let f: [Box<dyn Factor>; 10] = [
        Box::new(BandLu::new(&b, go).unwrap()),
        Box::new(TriLu::new(t.clone(), go).unwrap()),
        Box::new(Thomas::new(t.clone(), go).unwrap()),
        Box::new(ToeplitzTri::new(5, 1., 4., 1., go).unwrap()),
        Box::new(SpdTri::new(vec![1.0; 5], vec![0.0; 4], go).unwrap()),
        Box::new(SymTriLdl::new(vec![1.0; 5], vec![0.0; 4], go).unwrap()),
        Box::new(BandChol::new(&s, go).unwrap()),
        Box::new(CyclicLu::new(&cy, CyclicMethod::Folded, go).unwrap()),
        Box::new(CyclicLu::new(&cy, CyclicMethod::Bordered, go).unwrap()),
        Box::new(BlockCyclicLu::new(&BlockTri::new(5, 1, vec![1.; 5], vec![4.; 5], vec![1.; 5], true).unwrap(), go).unwrap()),
    ];
    for f in &f {
        assert_eq!(f.solve(&mut [1.0; 5], Trans::No, stop).err(), c);
        assert_eq!(f.solve(&mut [1.0; 4], Trans::No, go), Err(Error::Shape("the right-hand side's length isn't a multiple of n")));
    }
}

#[test]
fn sizes() {
    assert_eq!(BandMatrix::zeros(1 << 40, 1 << 40, 1, 1).err(), Some(Error::TooLarge));
    assert_eq!(BandMatrix::zeros(1 << 20, 1 << 20, usize::MAX, usize::MAX).err(), Some(Error::TooLarge));
    assert_eq!(CyclicBand::new(5, usize::MAX, 1, vec![]).err(), Some(Error::TooLarge));
    assert_eq!(ToeplitzTri::new(usize::MAX, 0., 1., 0., &no_cancel).err(), Some(Error::TooLarge));
    assert_eq!(toeplitz_eigenvalues(usize::MAX, 1., 1., 1., Corner::Plain).err(), Some(Error::TooLarge));
    assert_eq!(batch_solve(usize::MAX, 3, &mut [], &mut [], &mut [], &mut [], &no_cancel).err(), Some(Error::TooLarge));
    // a view of one number repeated without end
    let v = MatView::new(&[1.0], usize::MAX, usize::MAX, 0, 0, 0).unwrap();
    assert_eq!(BandMatrix::from_dense(&v).err(), Some(Error::TooLarge));
    // no rows, or no columns: refused before the other dimension is counted through (without optimization a loop over 2^63 columns)
    for (m, n) in [(0, usize::MAX), (0, 1 << 40), (usize::MAX, 0), (1 << 40, 0)] {
        let v = MatView::new(&[], m, n, 0, 1, 1).unwrap();
        assert_eq!(BandMatrix::from_dense(&v).err(), Some(Error::TooLarge));
    }
    let v = MatView::new(&[1.0], 1, usize::MAX, 0, 0, 0).unwrap();
    assert_eq!(BandMatrix::from_dia(3, 3, &[0], &v, Unused::Ignore).err(), Some(Error::TooLarge));
    let v = MatView::new(&[1.0], (1 << 31) + 1, 1, 0, 0, 0).unwrap();
    assert_eq!(BandMatrix::from_lapack(1, 1, 1 << 31, 0, &v, Unused::Ignore).err(), Some(Error::TooLarge));
    assert_eq!(SymBand::from_lapack(1, 1 << 31, &v, Uplo::Lower, Unused::Ignore).err(), Some(Error::TooLarge));
    // the diagonal -2^63, whose negative isn't an isize
    let v = MatView::new(&[1.0], 1, 1, 0, 0, 0).unwrap();
    assert_eq!(BandMatrix::from_dia(usize::MAX, 1, &[isize::MIN], &v, Unused::Ignore).err(), Some(Error::TooLarge));
    assert_eq!(BandMatrix::from_matlab(usize::MAX, 1, &[isize::MIN], &v, Unused::Ignore).err(), Some(Error::TooLarge));
    assert!(MatView::new(&[1.0], usize::MAX, usize::MAX, usize::MAX, isize::MIN, isize::MAX).is_err());
    let b = AbdBlock { nrows: usize::MAX, ncols: 0, shift: 0, data: vec![] };
    assert_eq!(AbdMatrix::new(vec![b.clone(), b]).err(), Some(Error::TooLarge));
    // bandwidths beyond the size are cut; empty matrices work
    let a = BandMatrix::zeros(3, 4, 100, 100).unwrap();
    assert_eq!((a.kl(), a.ku()), (2, 3));
    let e = BandLu::new(&BandMatrix::zeros(0, 0, 3, 3).unwrap(), &no_cancel).unwrap();
    assert_eq!((e.det().value(), e.solve(&mut [], Trans::No, &no_cancel)), (1.0, Ok(())));
}

/// How often a call asks whether to stop.
fn asked(f: &dyn Fn(Cancel)) -> usize {
    let n = Cell::new(0);
    f(&|| {
        n.set(n.get() + 1);
        false
    });
    n.get()
}

#[test]
fn asked_often_enough() {
    // a matrix of zeros stops at its first pivots: only the passes before the elimination are left, each of 210000 numbers
    let n = 70_000;
    let a = CyclicBand::tridiagonal(&vec![0.0; n], &vec![0.0; n], &vec![0.0; n]).unwrap();
    let k = [CyclicMethod::Folded, CyclicMethod::Bordered].map(|m| asked(&|c| assert!(CyclicLu::new(&a, m, c).is_err())));
    assert!(k[0] >= 25 && k[1] >= 64, "{k:?}");
    // 20 blocks without equations, each one column wider than the last; then the first column turns out to be zero
    let block = |nrows: usize, ncols: usize, shift, v| AbdBlock { nrows, ncols, shift, data: vec![v; nrows * ncols] };
    let mut v = vec![block(300, 300, 0, 0.0)];
    v.extend((301..=320).map(|k| block(0, k, 0, 0.0)));
    v.push(block(20, 320, 320, 0.0));
    let a = AbdMatrix::new(v).unwrap();
    let k = asked(&|c| assert_eq!(AbdLu::new(&a, c).unwrap_err(), Error::ZeroPivot { index: 0 }));
    assert!(k >= 20, "{k}");
}
