use predicates::stages::*;
use predicates::*;
use std::hash::Hasher;

/// The standard library's hash of a counter.
struct Rng(u64, u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.1 += 1;
        let mut h = std::hash::DefaultHasher::new();
        h.write_u64(self.0);
        h.write_u64(self.1);
        h.finish()
    }
    fn int(&mut self, m: i64) -> i64 {
        (self.next() % (2 * m + 1) as u64) as i64 - m
    }
    fn finite(&mut self) -> f64 {
        loop {
            let v = f64::from_bits(self.next());
            if v.is_finite() {
                return v;
            }
        }
    }
}

const A: [f64; 3] = [0.0, 0.0, 0.0];
const B: [f64; 3] = [1.0, 0.0, 0.0];
const C: [f64; 3] = [0.0, 1.0, 0.0];

#[test]
fn conventions() {
    assert_eq!(orient2d(&[0.0, 0.0], &[1.0, 0.0], &[0.0, 1.0]), Ok(1));
    assert_eq!(orient3d(&A, &B, &C, &[0.0, 0.0, -1.0]), Ok(1));
    let (a, b, c) = ([1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]);
    assert_eq!(orient2d(&a, &b, &c), Ok(1));
    assert_eq!(incircle(&a, &b, &c, &[0.0, 0.0]), Ok(1));
    assert_eq!(incircle(&a, &b, &c, &[0.0, -1.0]), Ok(0));
    assert_eq!(incircle(&a, &b, &c, &[0.0, 1.0f64.next_up()]), Ok(-1));
    assert_eq!(incircle(&a, &b, &c, &[0.0, 1.0f64.next_down()]), Ok(1));
    assert_eq!(incircle(&b, &a, &c, &[0.0, 0.0]), Ok(-1));
    let d = [0.0, 0.0, -1.0];
    assert_eq!(insphere(&A, &B, &C, &d, &[0.25, 0.25, -0.25]), Ok(1));
    assert_eq!(insphere(&A, &B, &C, &d, &[1.0, 1.0, -1.0]), Ok(0));
    assert_eq!(insphere(&A, &B, &C, &d, &[1.0, 1.0, -1.0f64.next_up()]), Ok(-1));
    assert_eq!(insphere(&B, &A, &C, &d, &[0.25, 0.25, -0.25]), Ok(-1));
    assert_eq!(orient2d_i64(&[0, 0], &[1, 0], &[0, 1]), 1);
    assert_eq!(orient3d_i64(&[0, 0, 0], &[1, 0, 0], &[0, 1, 0], &[0, 0, -1]), 1);
    assert_eq!(incircle_i64(&[1, 0], &[0, 1], &[-1, 0], &[0, 0]), 1);
    assert_eq!(insphere_i64(&[0, 0, 0], &[4, 0, 0], &[0, 4, 0], &[0, 0, -4], &[1, 1, -1]), 1);
}

#[test]
fn nan_and_infinity_are_errors_in_every_place() {
    for bad in [f64::NAN, -f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for other in [0.0, 1.0, 1e308, 5e-324] {
            for k in 0..15 {
                let mut x = [other; 15];
                x[k] = bad;
                let p3 = |i: usize| [x[3 * i], x[3 * i + 1], x[3 * i + 2]];
                let p2 = |i: usize| [x[2 * i], x[2 * i + 1]];
                assert_eq!(insphere(&p3(0), &p3(1), &p3(2), &p3(3), &p3(4)), Err(NonFinite));
                if k < 12 {
                    assert_eq!(orient3d(&p3(0), &p3(1), &p3(2), &p3(3)), Err(NonFinite));
                }
                if k < 8 {
                    assert_eq!(incircle(&p2(0), &p2(1), &p2(2), &p2(3)), Err(NonFinite));
                }
                if k < 6 {
                    assert_eq!(orient2d(&p2(0), &p2(1), &p2(2)), Err(NonFinite));
                    assert_eq!(integer_orient2d(&p2(0), &p2(1), &p2(2)), None);
                    assert_eq!(expansion_orient2d(&p2(0), &p2(1), &p2(2)), None);
                }
            }
        }
    }
}

/// Coordinates from a mixture that is often degenerate; whole range of exponents.
fn coord(r: &mut Rng, mode: u64) -> f64 {
    match mode {
        0 => r.int(3) as f64,
        1 => r.finite(),
        2 => (0.5 + r.int(3) as f64 * f64::EPSILON / 4.0) * if r.int(1) == 0 { 24.0 } else { 1.0 },
        3 => r.int(2) as f64 * 5e-324,
        4 => r.int(2) as f64 * 2f64.powi(1022) * if r.int(4) == 0 { 0.5 } else { 0.25 },
        _ => r.int(1 << 50) as f64 * 2f64.powi(-50),
    }
}

/// All stages agree with the public function, and swapping two points flips the sign.
#[test]
fn stages_agree_and_swaps_flip() {
    let mut r = Rng(0x1234_5678_9abc_def1, 0);
    for round in 0..60_000u64 {
        let mode = if round % 7 == 6 { None } else { Some(round % 7) };
        let mut q: [[f64; 3]; 5] = Default::default();
        for v in q.iter_mut().flatten() {
            let m = mode.unwrap_or_else(|| r.next() % 6);
            *v = coord(&mut r, m);
        }
        let p = q.map(|[x, y, _]| [x, y]);
        let (i, j) = ((r.next() % 5) as usize, (r.next() % 5) as usize);
        macro_rules! check {
            ($p:ident, $m:literal, $f:ident $a:ident $b:ident $c:ident $d:ident, $($k:literal)*) => {
                let s = $f($(&$p[$k]),*).unwrap();
                assert_eq!($d($(&$p[$k]),*), Some(s));
                for t in [$a($(&$p[$k]),*), $b($(&$p[$k]),*), $c($(&$p[$k]),*)] {
                    assert!(t.is_none() || t == Some(s), "{:?}", $p);
                }
                let (i, j) = (i % $m, j % $m);
                if i != j {
                    let mut o = $p;
                    o.swap(i, j);
                    assert_eq!($f($(&o[$k]),*), Ok(-s), "{:?}", $p);
                }
            };
        }
        check!(p, 3, orient2d filter_orient2d translated_orient2d expansion_orient2d integer_orient2d, 0 1 2);
        check!(q, 4, orient3d filter_orient3d translated_orient3d expansion_orient3d integer_orient3d, 0 1 2 3);
        check!(p, 4, incircle filter_incircle translated_incircle expansion_incircle integer_incircle, 0 1 2 3);
        check!(q, 5, insphere filter_insphere translated_insphere expansion_insphere integer_insphere, 0 1 2 3 4);
    }
}

/// Scaling by powers of two that stays exact changes nothing, across all windows.
#[test]
fn scaling() {
    let mut r = Rng(77, 0);
    for _ in 0..300 {
        let q: [[f64; 3]; 5] = std::array::from_fn(|_| std::array::from_fn(|_| r.int(20) as f64));
        let p = q.map(|[x, y, _]| [x, y]);
        let want = (
            orient2d(&p[0], &p[1], &p[2]),
            orient3d(&q[0], &q[1], &q[2], &q[3]),
            incircle(&p[0], &p[1], &p[2], &p[3]),
            insphere(&q[0], &q[1], &q[2], &q[3], &q[4]),
        );
        for e in (-1074..=1018).step_by(23) {
            let t = 2f64.powi(e / 2);
            let u = 2f64.powi(e - e / 2);
            let q = q.map(|a| a.map(|x| x * t * u));
            let p = p.map(|a| a.map(|x| x * t * u));
            let got = (
                orient2d(&p[0], &p[1], &p[2]),
                orient3d(&q[0], &q[1], &q[2], &q[3]),
                incircle(&p[0], &p[1], &p[2], &p[3]),
                insphere(&q[0], &q[1], &q[2], &q[3], &q[4]),
            );
            assert_eq!(got, want, "2^{e}");
        }
    }
}

/// `i64` and `f64` agree on integers that both hold.
#[test]
fn integers_agree() {
    let mut r = Rng(99, 0);
    for k in 0..40_000u32 {
        let m = 1i64 << (1 + k % 53);
        let q: [[i64; 3]; 5] = std::array::from_fn(|_| std::array::from_fn(|_| r.int(m)));
        let p = q.map(|[x, y, _]| [x, y]);
        let (fq, fp) = (q.map(|a| a.map(|x| x as f64)), p.map(|a| a.map(|x| x as f64)));
        assert_eq!(Ok(orient2d_i64(&p[0], &p[1], &p[2])), orient2d(&fp[0], &fp[1], &fp[2]));
        assert_eq!(Ok(orient3d_i64(&q[0], &q[1], &q[2], &q[3])), orient3d(&fq[0], &fq[1], &fq[2], &fq[3]));
        assert_eq!(Ok(incircle_i64(&p[0], &p[1], &p[2], &p[3])), incircle(&fp[0], &fp[1], &fp[2], &fp[3]));
        assert_eq!(
            Ok(insphere_i64(&q[0], &q[1], &q[2], &q[3], &q[4])),
            insphere(&fq[0], &fq[1], &fq[2], &fq[3], &fq[4])
        );
    }
}

/// Beyond 2^53 a conversion to f64 would lose the last bit.
#[test]
fn integers_are_not_converted() {
    let m = i64::MAX;
    assert_eq!(orient2d_i64(&[0, 0], &[m, m], &[m - 1, m - 1]), 0);
    assert_eq!(orient2d_i64(&[0, 0], &[m, m], &[m - 1, m - 2]), -1);
    assert_eq!(orient2d_i64(&[i64::MIN, i64::MIN], &[m, m], &[m, m - 1]), -1);
    assert_eq!(incircle_i64(&[i64::MIN, i64::MIN], &[m, i64::MIN], &[m, m], &[i64::MIN, m]), 0);
    assert_eq!(incircle_i64(&[i64::MIN, i64::MIN], &[m, i64::MIN], &[m, m], &[i64::MIN, m - 1]), 1);
}

#[test]
fn batches() {
    let n = 5000;
    let mut r = Rng(5, 0);
    let v: [Vec<[f64; 2]>; 4] = std::array::from_fn(|_| (0..n).map(|_| [r.int(9) as f64, r.int(9) as f64]).collect());
    let mut calls = 0;
    let got = incircle_batch(&v[0], &v[1], &v[2], &v[3], &mut || {
        calls += 1;
        false
    });
    let want: Vec<i8> = (0..n).map(|i| incircle(&v[0][i], &v[1][i], &v[2][i], &v[3][i]).unwrap()).collect();
    assert_eq!(got, Ok(want));
    assert_eq!(calls, n.div_ceil(CANCEL_STRIDE));
    // cancelled at once, and in the middle
    assert_eq!(incircle_batch(&v[0], &v[1], &v[2], &v[3], &mut || true), Err(BatchError::Cancelled));
    let mut left = 3;
    let stop = &mut || {
        left -= 1;
        left == 0
    };
    assert_eq!(orient2d_batch(&v[0], &v[1], &v[2], stop), Err(BatchError::Cancelled));
    assert_eq!(left, 0);
    // lengths, empty, NaN
    assert_eq!(orient2d_batch(&v[0], &v[1], &v[2][1..], &mut || false), Err(BatchError::LengthMismatch));
    assert_eq!(orient2d_batch(&[], &[], &[], &mut || false), Ok(vec![]));
    let mut w = v[2].clone();
    w[4321][1] = f64::NAN;
    w[4999][0] = f64::INFINITY;
    assert_eq!(orient2d_batch(&v[0], &v[1], &w, &mut || false), Err(BatchError::NonFinite { row: 4321 }));
    // the other forms
    let i = v.each_ref().map(|c| c.iter().map(|p| p.map(|x| x as i64)).collect::<Vec<_>>());
    assert_eq!(orient2d_batch(&v[0], &v[1], &v[2], &mut || false), orient2d_i64_batch(&i[0], &i[1], &i[2], &mut || false));
    assert_eq!(got_i64(&i), incircle_batch(&v[0], &v[1], &v[2], &v[3], &mut || false));
    let q = v.each_ref().map(|c| c.iter().map(|p| [p[0], p[1], p[0] - p[1]]).collect::<Vec<_>>());
    let j = q.each_ref().map(|c| c.iter().map(|p| p.map(|x| x as i64)).collect::<Vec<_>>());
    let no = &mut || false;
    let s = orient3d_batch(&q[0], &q[1], &q[2], &q[3], no);
    assert_eq!(s, Ok(vec![0; n])); // all on the plane z = x - y
    assert_eq!(s, orient3d_i64_batch(&j[0], &j[1], &j[2], &j[3], no));
    let t = insphere_batch(&q[0], &q[1], &q[2], &q[3], &q[0], no);
    assert_eq!(t, Ok(vec![0; n])); // a repeated point
    assert_eq!(t, insphere_i64_batch(&j[0], &j[1], &j[2], &j[3], &j[0], no));
}

fn got_i64(i: &[Vec<[i64; 2]>; 4]) -> Result<Vec<i8>, BatchError> {
    incircle_i64_batch(&i[0], &i[1], &i[2], &i[3], &mut || false)
}

#[test]
fn expansions() {
    use ExpansionError::*;
    let e = |v: &[f64]| Expansion::from_components(v);
    // overlapping, unsorted, cancelling
    let x = e(&[1.0, 1e-300, -1.0, 3.0, -1e-300, 1e200]).unwrap();
    assert_eq!(x.components(), [3.0, 1e200]);
    assert_eq!(x.sub(&x).unwrap().sign(), 0);
    assert_eq!(e(&[]).unwrap().components(), []);
    assert_eq!(e(&[0.0, -0.0]).unwrap().sign(), 0);
    assert_eq!(e(&[1e16, 1.0, -1e16, -1.0, -5e-324]).unwrap().sign(), -1);
    // errors
    assert_eq!(e(&[1.0, f64::NAN]).unwrap_err(), NonFinite);
    assert_eq!(e(&[f64::INFINITY]).unwrap_err(), NonFinite);
    assert_eq!(e(&[2f64.powi(990)]).unwrap_err(), OutsideWindow);
    // long lists, also next to the upper end of the window
    assert_eq!(e(&vec![1.0; 4097]).unwrap().components(), [4097.0]);
    let ends: Vec<f64> = (0..100_000).map(|i| if i % 2 == 0 { 1.5 * 2f64.powi(989) } else { 5e-324 }).collect();
    let back: Vec<f64> = ends.iter().map(|v| -v).collect();
    assert_eq!(e(&[ends.clone(), back].concat()).unwrap().sign(), 0);
    assert_eq!(e(&ends).unwrap_err(), OutsideWindow);
    let big = e(&[2f64.powi(989)]).unwrap();
    assert_eq!(big.add(&big).unwrap_err(), OutsideWindow);
    assert_eq!(big.mul(&big).unwrap_err(), OutsideWindow);
    // the lower limit of the product is sharp: 2^-537 * 2^-537 = 2^-1074
    let s = e(&[2f64.powi(-537)]).unwrap();
    assert_eq!(s.mul(&s).unwrap().components(), [5e-324]);
    let t = e(&[1.5 * 2f64.powi(-537)]).unwrap();
    assert_eq!(s.mul(&t).unwrap_err(), OutsideWindow);
    // zero times anything
    assert_eq!(e(&[]).unwrap().mul(&big).unwrap().sign(), 0);
    // (x + y)(x - y) = x^2 - y^2
    let (x, y) = (e(&[1.0, 2f64.powi(-80), 2f64.powi(-200)]).unwrap(), e(&[0.1, 1e-40]).unwrap());
    let l = x.add(&y).unwrap().mul(&x.sub(&y).unwrap()).unwrap();
    let r = x.mul(&x).unwrap().sub(&y.mul(&y).unwrap()).unwrap();
    assert_eq!(l.sub(&r).unwrap().sign(), 0);
    assert_eq!(l.sign(), 1);
    // the sum that FAST-EXPANSION-SUM leaves not strongly nonoverlapping (check/theorem13.py)
    let x = e(&[2f64.powi(-14), 2f64.powi(40), 2f64.powi(42)]).unwrap();
    let y = e(&[f64::from_bits(0x3f36_0a78_0000_0000), f64::from_bits(0xc29f_9cab_2f24_2787)]).unwrap();
    let z = x.add(&y).unwrap();
    assert_eq!(z.sign(), -1);
    assert_eq!(z.sub(&x).unwrap().sub(&y).unwrap().sign(), 0);
}
