//! Large arguments, doubles, limits, errors and cancellation. Values are checked by check/, which uses other formulas.
mod common;
use common::*;
use sf_wigner::*;
use sf_wigner_check::{exact, nearest, Symbol};

fn certify(symbol: Symbol) -> Exact {
    let s = &mut never();
    let v = match symbol {
        Symbol::ThreeJ(j, m) => wigner_3j(j, m, s),
        Symbol::ClebschGordan(j, m) => clebsch_gordan(j, m, s),
        Symbol::SixJ([a, b, c, d, e, f]) => wigner_6j([a, b, c], [d, e, f], s),
        Symbol::Racah(j) => racah_w(j, s),
        Symbol::NineJ(j) => wigner_9j(j, s),
        Symbol::Gaunt(l, m) => gaunt(l, m, s),
    }
    .unwrap();
    let c = claim(&v);
    assert_eq!(exact(symbol, &c), Ok(()), "{symbol:?} {v}");
    assert!(nearest(&c, v.to_f64(&mut || false).unwrap()), "{symbol:?} {v} {:?}", v.to_f64(&mut || false).unwrap());
    v
}

// Each random test runs a small part by default and all of it with `cargo test -- --ignored`.
#[test]
fn random_three_j() {
    three_j(&[(8, 500), (40, 500), (300, 50), (2000, 4)]);
}
#[test]
#[ignore = "long"]
fn random_three_j_long() {
    three_j(&[(8, 500), (40, 500), (300, 200), (2000, 25)]);
}
fn three_j(sizes: &[(i32, usize)]) {
    let mut r = Random(1000);
    for &(max, n) in sizes {
        for _ in 0..n {
            let (j, m) = r.three(max);
            certify(Symbol::ThreeJ(j, m));
            certify(Symbol::ClebschGordan(j, [m[0], m[1], -m[2]]));
        }
    }
}

#[test]
fn random_six_j() {
    six_j(&[(8, 500), (40, 500), (300, 30), (2000, 1)]);
}
#[test]
#[ignore = "long"]
fn random_six_j_long() {
    six_j(&[(8, 500), (40, 500), (300, 150), (2000, 20)]);
}
fn six_j(sizes: &[(i32, usize)]) {
    let mut r = Random(1100);
    for &(max, n) in sizes {
        for _ in 0..n {
            let j = r.six(max);
            certify(Symbol::SixJ(j));
            let [a, b, c, d, e, f] = j;
            certify(Symbol::Racah([a, b, e, d, c, f]));
        }
    }
}

#[test]
fn random_nine_j() {
    let mut r = Random(1200);
    for (max, n) in [(6, 400), (20, 200), (80, 40), (400, 6)] {
        for _ in 0..n {
            certify(Symbol::NineJ(r.nine(max)));
        }
    }
    certify(Symbol::NineJ([[400; 3]; 3]));
}

#[test]
fn random_gaunt() {
    gaunts(120, [10, 40, 40, 40, 10, 40, 40, 300]);
    gaunts(4, [2000; 8]);
}
#[test]
#[ignore = "long"]
fn random_gaunt_long() {
    gaunts(300, [10, 40, 300, 2000, 2000, 2000, 2000, 2000]);
}
fn gaunts(count: usize, sizes: [i32; 8]) {
    let mut r = Random(1300);
    let mut n = 0;
    while n < count {
        let max = sizes[n % 8];
        let (j, m) = r.three(max);
        if j.iter().all(|x| x % 2 == 0) && j.iter().sum::<i32>() % 4 == 0 {
            assert!(certify(Symbol::Gaunt(j, m)).over_sqrt_pi());
            n += 1;
        }
    }
}

/// The largest arguments; stretched and flat triangles; values below the range of doubles, and subnormal ones.
#[test]
fn extremes() {
    certify(Symbol::SixJ([1000, 1000, 2000, 1000, 1000, 0]));
    certify(Symbol::Gaunt([2000; 3], [600, -1000, 400]));
    certify(Symbol::ThreeJ([1999, 1999, 0], [777, -777, 0]));
    certify(Symbol::ThreeJ([1999, 1, 2000], [1999, 1, -2000]));
    certify(Symbol::SixJ([0; 6]));
    underflow(4, 1);
}
#[test]
#[ignore = "long"]
fn extremes_long() {
    let top = 2000;
    certify(Symbol::ThreeJ([top; 3], [0; 3]));
    certify(Symbol::ThreeJ([top; 3], [2, -2, 0]));
    certify(Symbol::SixJ([top; 6]));
    certify(Symbol::Gaunt([top; 3], [0; 3]));
    certify(Symbol::Gaunt([top; 3], [600, -1000, 400]));
    certify(Symbol::ThreeJ([1999, 1999, 0], [777, -777, 0]));
    certify(Symbol::ThreeJ([1999, 1, 2000], [1999, 1, -2000]));
    certify(Symbol::ThreeJ([1000, 1000, 2000], [0, 0, 0]));
    assert!(certify(Symbol::ThreeJ([2000, 1000, 1000], [0, 1000, -1000])).to_f64(&mut || false).unwrap().abs() < 2e-302);
    certify(Symbol::SixJ([1000, 1000, 2000, 1000, 1000, 2000]));
    certify(Symbol::SixJ([1000, 1000, 2000, 1000, 1000, 0]));
    certify(Symbol::SixJ([0; 6]));
    underflow(1, 5);
}
fn underflow(step: usize, least: i32) {
    // from normal over subnormal doubles to 0 (3j symbols stay above: the smallest one known is about 2^-1003)
    let (mut normal, mut subnormal, mut zero, mut minus) = (0, 0, 0, 0);
    let mut r = Random(1400);
    for k in (640..=760).step_by(step) {
        let [a, b, c, d, e, f] = [566, 866, 300, 578, 854, 288].map(|j| 2 * (j * k / 1000 + r.range(0, 1)));
        let v = certify(Symbol::SixJ([a, b, c, d, e, f]));
        let x = v.to_f64(&mut || false).unwrap();
        if v.is_zero() {
            continue; // no triangle after rounding
        }
        assert_eq!(x.is_sign_negative(), v.is_negative());
        minus += i32::from(v.is_negative());
        if x == 0.0 { zero += 1 } else if x.abs() < f64::MIN_POSITIVE { subnormal += 1 } else { normal += 1 }
    }
    assert!(normal > least && subnormal > least && zero > least && minus > least, "{normal} {subnormal} {zero} {minus}");
}

#[test]
fn printed() {
    assert_eq!(j3([4, 4, 4], [0, 0, 0]).to_string(), "-sqrt(70)/35");
    assert_eq!(j3([4, 4, 4], [2, -4, 2]).to_string(), "-sqrt(105)/35");
    assert_eq!(cg([1, 1, 2], [1, 1, 2]).to_string(), "1");
    assert_eq!(j6([4, 4, 4], [4, 4, 4]).to_string(), "-3/70");
    assert_eq!(gaunt([0; 3], [0; 3], &mut never()).unwrap().to_string(), "1/(2*sqrt(pi))");
    assert_eq!(gaunt([2, 2, 0], [2, -2, 0], &mut never()).unwrap().to_string(), "-1/(2*sqrt(pi))");
    assert_eq!(gaunt([2, 2, 4], [0; 3], &mut never()).unwrap().to_string(), "sqrt(5)/(5*sqrt(pi))");
    // 0 has one form, whatever it is the value of
    let zero = j3([2, 2, 2], [0; 3]);
    assert!(zero.is_zero() && !zero.over_sqrt_pi());
    for l3 in [2, 8] {
        assert_eq!(gaunt([2, 2, l3], [0; 3], &mut never()).unwrap(), zero);
    }
    assert_eq!(gaunt([6, 6, 4], [4, -4, 0], &mut never()).unwrap(), zero); // the sum is 0: 3 m^2 = j (j+1)
}

/// First every j, in order, then the parities; only then the selection rules. No argument overflows.
#[test]
fn errors() {
    let s = &mut never();
    assert_eq!(wigner_3j([-1, 5000, 0], [0; 3], s), Err(Error::Negative));
    assert_eq!(wigner_3j([5000, -1, 0], [1, 0, 0], s), Err(Error::Negative));
    for f in [wigner_3j, clebsch_gordan, gaunt] {
        assert!(f([2000, 2000, 0], [0; 3], s).is_ok());
        assert!(!f([2002, 2002, 0], [0; 3], s).unwrap().is_zero());
        assert_eq!(f([2001, 2000, 0], [0; 3], s), Err(Error::Parity));
        assert!(f([i32::MAX - 1, 0, 0], [0; 3], s).unwrap().is_zero());
        assert!(f([i32::MAX - 1; 3], [i32::MAX - 1, 2, 0], s).unwrap().is_zero());
        assert_eq!(f([0, 0, i32::MIN], [0; 3], s), Err(Error::Negative));
        assert_eq!(f([2, 2, 2], [0, 0, 1], s), Err(Error::Parity));
        assert!(f([2, 2, 2], [i32::MIN; 3], s).unwrap().is_zero());
        assert!(f([2, 2, 2], [i32::MAX - 1, i32::MAX - 1, 4], s).unwrap().is_zero());
    }
    // a half-integer l is no degree of a spherical harmonic
    assert_eq!(gaunt([1, 1, 0], [1, -1, 0], s), Err(Error::Parity));
    assert!(wigner_6j([2000, 2000, 0], [0, 0, 2000], s).is_ok());
    assert_eq!(wigner_6j([2, 2, 2], [2, 2, i32::MAX], s), Ok(wigner_3j([0, 0, 2], [0; 3], s).unwrap())); // 0
    assert_eq!(wigner_6j([2, 2, 2], [2, -2, 2], s), Err(Error::Negative));
    assert!(wigner_6j([2, 2, 1], [2, 2, 2], s).unwrap().is_zero());
    assert!(racah_w([0, 0, 0, 0, 0, i32::MAX], s).unwrap().is_zero());
    assert_eq!(racah_w([0, 0, 0, 0, 0, -1], s), Err(Error::Negative));
    assert!(wigner_9j([[400, 400, 0]; 3], s).is_ok());
    assert_eq!(wigner_9j([[0; 3], [0; 3], [0, 0, i32::MAX]], s).map(|x| x.is_zero()), Ok(true));
    assert_eq!(wigner_9j([[0; 3], [0; 3], [0, 0, -1]], s), Err(Error::Negative));
    assert_eq!(Error::Parity.to_string(), "j - m is not an integer");
}

/// Where the selection rules decide, no sum is started: `stop` isn't asked. And the sums have no needless terms.
#[test]
fn no_work_for_zeros() {
    let count = |symbol: Symbol| {
        let mut n = 0;
        let s = &mut || {
            n += 1;
            false
        };
        let v = match symbol {
            Symbol::ThreeJ(j, m) => wigner_3j(j, m, s),
            Symbol::ClebschGordan(j, m) => clebsch_gordan(j, m, s),
            Symbol::SixJ([a, b, c, d, e, f]) => wigner_6j([a, b, c], [d, e, f], s),
            Symbol::Racah(j) => racah_w(j, s),
            Symbol::NineJ(j) => wigner_9j(j, s),
            Symbol::Gaunt(l, m) => gaunt(l, m, s),
        };
        (v.unwrap().is_zero(), n)
    };
    let (mut j, mut m) = ([4; 3], [0; 3]);
    for i in 0..3 {
        // |m| = j + 1, both signs
        for x in [6, -6] {
            (m[i], m[(i + 1) % 3], m[(i + 2) % 3]) = (x, -x / 3, -x / 3 * 2);
            assert_eq!(count(Symbol::ThreeJ(j, m)), (true, 0), "{m:?}");
        }
        // a side one longer than the other two together, or a half too long
        for x in [10, 9] {
            j[i] = x;
            if x == 10 {
                assert_eq!(count(Symbol::ThreeJ(j, [0; 3])), (true, 0));
                assert_eq!(count(Symbol::Gaunt(j, [0; 3])), (true, 0));
            }
            for k in 0..2 {
                let mut l = [4; 6];
                l[..3].copy_from_slice(&j);
                l.rotate_right(3 * k);
                assert_eq!(count(Symbol::SixJ(l)), (true, 0));
                assert_eq!(count(Symbol::NineJ([j, [4; 3], [4; 3]])), (true, 0));
            }
            j[i] = 4;
        }
    }
    assert_eq!(count(Symbol::Gaunt([4, 4, 2], [0; 3])), (true, 0));
    // x = 2 is the only possible one: one question for each of its three sums, and the last one
    assert_eq!(count(Symbol::NineJ([[4, 4, 4], [4, 4, 0], [4, 4, 4]])), (false, 4));
    assert_eq!(count(Symbol::NineJ([[4, 4, 4], [0, 4, 4], [4, 4, 4]])), (false, 4));
    assert_eq!(count(Symbol::NineJ([[0, 4, 4], [4, 4, 4], [4, 4, 4]])), (false, 4));
}

/// The number of questions against the known number of terms, and a stop at any of them.
#[test]
fn stop() {
    fn run(at: usize, f: &dyn Fn(Stop) -> Result<Exact, Error>) -> (usize, Result<Exact, Error>) {
        let mut n = 0;
        let r = f(&mut || {
            n += 1;
            n == at
        });
        (n, r)
    }
    // (a+1) terms with a = j1+j2-j3 = 1000 at m = 0, (300+1) for 9j: at least one question for 32 terms
    let work: [(&dyn Fn(Stop) -> Result<Exact, Error>, usize); 4] = [
        (&|s| wigner_3j([2000; 3], [0; 3], s), 1001 / 32),
        (&|s| gaunt([2000; 3], [0; 3], s), 2 * 1001 / 32),
        (&|s| wigner_6j([2000; 3], [2000; 3], s), 1001 / 32),
        // x from 0 to 60, one sum of at least one term for each of three 6j symbols, and one question at the end
        (&|s| wigner_9j([[60; 3]; 3], s), 3 * 61 + 1),
    ];
    for (f, least) in work {
        let (n, all) = run(0, f);
        assert!(all.is_ok() && n >= least, "{n} {least}");
        for at in (1..=n).step_by(n / 20 + 1).chain([n]) {
            assert_eq!(run(at, f), (at, Err(Error::Cancelled)));
        }
    }
}
