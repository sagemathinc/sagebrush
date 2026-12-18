//! PolyModulusPre (the forward transforms of 1/rev(f) and f kept) gives
//! PolyModulus's results, on every transform route: m's own transform (an
//! NTT prime), one, two and three primes combined, a composite modulus; at
//! the cutoffs and the transform lengths' powers of two; for dense and
//! sparse f; for the dividend lengths that take its own route and those
//! that take PolyModulus's.  Its work stays within its bounds, and its kept
//! bytes within polymod_pre_bytes.

use sagebrush_arith::cost::{metered, Meter};
use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_poly::{
    mul, mulmod_pre_work, polymod_pre_bytes, polymod_pre_new_work, powmod_pre_work, reduce_pre_work, PolyModulus, PolyModulusPre,
};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn poly(&mut self, len: usize, n: u64) -> Vec<u64> {
        (0..len).map(|_| self.next() % n).collect()
    }
}

/// Moduli on each route: an NTT prime (its own transform), 1, 2 and 3
/// primes combined (small, 32-bit and 64-bit n), a composite n.
const MODULI: [u64; 6] = [4601552919265804289, 65537, 1_000_003, (1 << 31) - 1, 18446744073709551557, 1 << 40];

/// Lengths of f around DIV_CUTOFF and the transform lengths' powers of two.
const LENGTHS: [usize; 13] = [1, 2, 41, 59, 60, 61, 64, 65, 66, 128, 129, 257, 600];

/// f of length lf with a unit leading coefficient (1 for a composite n).
fn modulus_poly(rng: &mut Rng, lf: usize, n: u64) -> Vec<u64> {
    let mut f = rng.poly(lf, n);
    f[lf - 1] = 1;
    f
}

fn units(f: impl FnOnce()) -> u64 {
    let mut meter = Meter::accounting(u64::MAX);
    metered(&mut meter, f);
    meter.used()
}

#[test]
fn the_same_results_as_polymodulus() {
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
    for &n in &MODULI {
        let m = Modulus::new(n);
        for &lf in &LENGTHS {
            let f = modulus_poly(&mut rng, lf, n);
            let pm = PolyModulus::new(&f, &m);
            let pre = PolyModulusPre::new(&f, &m);
            assert!(pre.bytes() as u64 <= polymod_pre_bytes(lf).unwrap(), "n {n} lf {lf}: bytes");
            // every dividend length from short to past the stored inverse's
            // reach (2 lf - 1: a quotient of lf coefficients)
            let lxs: Vec<usize> = if lf < 8 { (0..=2 * lf).collect() } else { vec![0, lf - 1, lf, lf + 38, lf + 39, lf + 40, 2 * lf - 3, 2 * lf - 2, 2 * lf - 1, 2 * lf] };
            for lx in lxs {
                let x = rng.poly(lx, n);
                assert_eq!(pre.reduce(&x), pm.reduce(&x), "n {n} lf {lf} lx {lx}: reduce");
            }
            let l = lf - 1;
            let (a, b) = (rng.poly(l, n), rng.poly(l, n));
            assert_eq!(pre.mulmod(&a, &b), pm.mulmod(&a, &b), "n {n} lf {lf}: mulmod");
            assert_eq!(pre.mulmod(&a, &a), pm.mulmod(&a, &a), "n {n} lf {lf}: square");
            let e = [rng.next(), rng.next() >> 7];
            assert_eq!(pre.powmod(&a, &e), pm.powmod(&a, &e), "n {n} lf {lf}: powmod");
        }
    }
}

/// x^deg + c: 1/rev(f) is short (one coefficient), its precision deg.
#[test]
fn sparse_moduli() {
    let mut rng = Rng(77);
    for &n in &MODULI {
        let m = Modulus::new(n);
        for (deg, c) in [(100usize, 3u64), (257, 1), (1000, 5)] {
            let mut f = vec![0u64; deg + 1];
            f[0] = c % n;
            f[deg] = 1;
            let pm = PolyModulus::new(&f, &m);
            let pre = PolyModulusPre::new(&f, &m);
            let (a, b) = (rng.poly(deg, n), rng.poly(deg, n));
            assert_eq!(pre.mulmod(&a, &b), pm.mulmod(&a, &b), "n {n} deg {deg}");
            assert_eq!(pre.reduce(&mul(&a, &b, &m)), pm.reduce(&mul(&a, &b, &m)), "n {n} deg {deg}");
        }
    }
}

#[test]
fn work_within_the_bounds() {
    let mut rng = Rng(5);
    for &n in &MODULI {
        let m = Modulus::new(n);
        for &lf in &LENGTHS {
            let f = modulus_poly(&mut rng, lf, n);
            let mut pre = None;
            let w = units(|| pre = Some(PolyModulusPre::new(&f, &m)));
            assert!(w <= polymod_pre_new_work(lf).unwrap(), "n {n} lf {lf}: new {w}");
            let pre = pre.unwrap();
            for lx in [lf.saturating_sub(1), lf, lf + 39, lf + 40, (2 * lf).saturating_sub(3), 2 * lf - 1] {
                let x = rng.poly(lx, n);
                let w = units(|| drop(pre.reduce(&x)));
                assert!(w <= reduce_pre_work(lf, lx).unwrap(), "n {n} lf {lf} lx {lx}: reduce {w}");
            }
            let l = lf - 1;
            for (la, lb) in [(l, l), (l / 2, l), (1, l)] {
                let (a, b) = (rng.poly(la, n), rng.poly(lb, n));
                let w = units(|| drop(pre.mulmod(&a, &b)));
                assert!(w <= mulmod_pre_work(lf, la, lb).unwrap(), "n {n} lf {lf} ({la}, {lb}): mulmod {w}");
            }
            let a = rng.poly(l, n);
            let e = [rng.next(), rng.next()];
            let ebits = 128 - e[1].leading_zeros() as u64;
            let w = units(|| drop(pre.powmod(&a, &e)));
            assert!(w <= powmod_pre_work(lf, l, 2, ebits).unwrap(), "n {n} lf {lf}: powmod {w}");
        }
    }
}

/// The kept transforms are what makes the reductions cheaper: a powmod at
/// a Frobenius-like size does fewer units than PolyModulus's.
#[test]
fn fewer_units_than_polymodulus() {
    let mut rng = Rng(11);
    for &n in &[4611686018427387847u64, 18446744073709551557] {
        let m = Modulus::new(n);
        let lf = 841;
        let f = modulus_poly(&mut rng, lf, n);
        let (pm, pre) = (PolyModulus::new(&f, &m), PolyModulusPre::new(&f, &m));
        let a = rng.poly(lf - 1, n);
        let e = [n];
        let (wb, wp) = (units(|| drop(pm.powmod(&a, &e))), units(|| drop(pre.powmod(&a, &e))));
        assert!(wp * 10 < wb * 9, "n {n}: {wp} units against PolyModulus's {wb}");
    }
}

/// The bounds are checked: a length whose transforms cannot exist gives
/// None, never a panic or a wrapped value; and the modulus reads back.
#[test]
fn bounds_fail_closed_and_the_modulus_reads_back() {
    let half = usize::MAX / 2 + 2;
    assert_eq!(polymod_pre_bytes(half), None);
    assert_eq!(polymod_pre_new_work(half), None);
    assert_eq!(reduce_pre_work(half, half + 39), None);
    assert_eq!(mulmod_pre_work(half, half - 1, half - 1), None);
    assert_eq!(powmod_pre_work(half, half - 1, 1, 64), None);
    // f.len() = 65 = 2^6 + 1: both kept transforms at 128 points
    let m = Modulus::new(101);
    let mut f = vec![0u64; 65];
    f[0] = 1;
    f[64] = 1;
    let pre = PolyModulusPre::new(&f, &m);
    assert_eq!(pre.bytes(), 2 * 128 * 8);
    assert_eq!(polymod_pre_bytes(65), Some(3 * (128 + 128) * 8));
    assert_eq!(pre.modulus().f, f);
    // f.len() = 66: 1/rev(f) at 256 points, f at 128
    f.insert(0, 0);
    let pre = PolyModulusPre::new(&f, &m);
    assert_eq!(pre.bytes(), (256 + 128) * 8);
}
