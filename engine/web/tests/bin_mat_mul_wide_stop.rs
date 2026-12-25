//! Stop inside the binary nmod_mat_mul_wide (the interrupt crate's test
//! hooks): at every check in turn, the call ends, its reservation is
//! released, the units it charged are at most the whole call's, and the
//! next call works; and the checks are close enough together: each phase
//! of the work (the constants, the residues, the products, the recombined
//! entries) meets them.  One test: the hooks and the flag are global.

use sagebrush_arith::cost::{metered, Family, Meter};
use sagebrush_interrupt::hooks;
use sagebrush_web::bin_ops::{call_bin, ECH_CHUNK};
use sagebrush_wire as wire;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn u641(w: &[u64]) -> Vec<u8> {
    let mut v = Vec::new();
    wire::put_u641(&mut v, w);
    v
}

/// The request for an r x k by k x c product of random entries over
/// n = 2^(64 l) - 59 (l words), and the units it charges.
fn req(l: usize, r: usize, k: usize, c: usize, s: &mut u64) -> Vec<u8> {
    let mut n = vec![u64::MAX; l];
    n[0] -= 58;
    let mut mat = |rows: usize, cols: usize| {
        let w: Vec<u64> = (0..rows * cols * l).map(|_| rng(s) >> 1).collect();
        let mut m = b"MAT1".to_vec();
        m.extend_from_slice(&(rows as u32).to_le_bytes());
        m.extend_from_slice(&((cols * l) as u32).to_le_bytes());
        m.extend(u641(&w));
        m
    };
    let args = [u641(&n), mat(r, k), mat(k, c)];
    let op = "nmod_mat_mul_wide";
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(op.len() as u32).to_le_bytes());
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in &args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

#[test]
fn stop_in_every_phase_releases_and_charges_a_prefix() {
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let mut s = 0x5eed_u64;
    // most of the work in the products, in the factors' residues, and in
    // the recombined entries
    for (l, r, k, c) in [(2usize, 64usize, 64usize, 64usize), (4, 1, 8192, 1), (9, 80, 1, 80)] {
        let q = req(l, r, k, c, &mut s);
        hooks::reset();
        hooks::trace();
        let mut whole = Meter::accounting(u64::MAX);
        let full = metered(&mut whole, || call_bin(&q));
        assert!(matches!(wire::parse_reply(&full), Ok(Ok(_))));
        let [scan, decode, product, reply] = ["scan", "decode", "product", "reply"].map(|ph| hooks::traced(ph).len());
        let total = hooks::total();
        hooks::reset();
        let words = l * (r * k + k * c);
        assert!(scan >= words / ECH_CHUNK && decode >= words / ECH_CHUNK, "{scan} scan and {decode} decode checks for {words} words");
        assert!(reply >= (l * r * c).div_ceil(ECH_CHUNK), "{reply} reply checks");
        let work = whole.units().get(Family::MulSchool);
        assert!(product as u64 >= work >> 18, "{l} words {r}x{k}x{c}: {product} product checks for {work} multiply-adds");
        let held = sagebrush_web::sb_outstanding_bytes();
        for i in 1..=total {
            hooks::reset();
            hooks::arm_at(i);
            let mut meter = Meter::accounting(u64::MAX);
            let out = sagebrush_interrupt::catch(|| metered(&mut meter, || call_bin(&q)));
            let at = hooks::stopped_in();
            hooks::reset();
            sagebrush_interrupt::clear();
            assert!(out.is_err(), "check {i}: no Stop");
            assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "check {i} ({at}): the reservation is released");
            for (got, all) in meter.units().0.iter().zip(whole.units().0) {
                assert!(*got <= all, "check {i} ({at}): {:?} of {:?}", meter.units(), whole.units());
            }
        }
        assert_eq!(call_bin(&q), full);
    }
}
