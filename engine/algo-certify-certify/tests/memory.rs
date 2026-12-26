//! `Limits::max_bits` bounds what is computed and stored (Linux: the peak of the process, so a test of its own).
use nu_lp_certify::*;
use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;
use Status::*;

/// Peak resident memory so far, in MB.
fn peak() -> Option<u64> {
    let s = std::fs::read_to_string("/proc/self/status").ok()?;
    let l = s.lines().find(|l| l.starts_with("VmHWM"))?;
    Some(l.split_whitespace().nth(1)?.parse::<u64>().ok()? / 1024)
}

/// The growth of the peak during f. (Writing 5 to clear_refs sets the peak back to the present size.)
fn grows_by<T>(what: &str, over: &mut Vec<String>, f: impl FnOnce() -> T) -> T {
    let _ = std::fs::write("/proc/self/clear_refs", "5");
    let before = peak();
    let r = f();
    if let (Some(a), Some(b)) = (before, peak()) {
        println!("{what}: {} MB", b.saturating_sub(a));
        if b > a + 40 {
            over.push(format!("{what}: {} MB", b - a));
        }
    }
    r
}

#[test]
fn nothing_grows_as_rows_times_bits() {
    let int = |n: i64| Q::from_integer(n.into());
    let bits = 400_000usize;
    // (2^bits + 2) / 3^k
    let long = Q::new_raw((BigInt::one() << bits) + BigInt::from(2), BigInt::from(3).pow(252_400));
    let small = Ctl { limits: Limits { max_bits: 20_000_000 }, ..Ctl::default() };
    let m = 5000;
    let e = (0..m).map(|i| (i, 0, int(1 + i as i64 % 9))).collect();
    let lp = Lp::new(vec![int(1)], e, vec![Some(int(0)); m], vec![None; m], vec![Some(long.clone())], vec![None], &small).unwrap();
    let rows = vec![Basic; m];
    let zero = vec![Q::zero(); m];
    let mut over = vec![];

    // 5000 activities of 800,000 bits each would be 500 MB
    let v = grows_by("check_basis", &mut over, || check_basis(&lp, &[AtLower], &rows, &small));
    assert!(matches!(v, Ok(BasisVerdict::ProvedOptimal { .. })));
    // (y = 0 gives the bound c_0 x_0, the objective)
    let v = grows_by("check_pair", &mut over, || check_pair(&lp, &[long.clone()], &zero, &small));
    assert!(matches!(v, Ok(PairVerdict::ProvedOptimal { .. })));
    let v = grows_by("check_ray", &mut over, || check_ray(&lp, &[long.clone()], &[long.clone()], &small));
    assert!(matches!(v, Ok(RayVerdict::NotDescending { .. })));
    // repair does keep the activities: it must refuse, and early (the callback ends it if it goes on)
    let left = std::cell::Cell::new(300u32);
    let enough = || left.replace(left.get().saturating_sub(1)) == 0;
    let few = Ctl { cancel: &enough, ..small };
    let v = grows_by("repair", &mut over, || repair(&lp, &[AtLower], &rows, RepairOptions::default(), &few));
    if !matches!(v, Err(Error::TooLarge(_))) {
        over.push("repair didn't refuse".into());
    }

    // one row and 5000 columns: the terms z_j l_j of a dual value, 2^-bits times an integer each
    let y = [Q::new_raw(BigInt::one(), BigInt::one() << bits)];
    let n = 5000;
    let e = (0..n).map(|j| (0, j, int(-1 - j as i64 % 9))).collect();
    let lp = Lp::new(vec![int(1); n], e, vec![Some(int(1))], vec![None], vec![Some(int(1)); n], vec![None; n], &small).unwrap();
    let v = grows_by("exact_bound", &mut over, || exact_bound(&lp, &y, &small));
    assert!(matches!(v, Ok(BoundVerdict::Bound(_))));
    let v = grows_by("check_farkas", &mut over, || check_farkas(&lp, &y, &small));
    assert!(matches!(v, Ok(FarkasVerdict::ProvedInfeasible { .. })));
    assert!(over.is_empty(), "{over:?}");
}
