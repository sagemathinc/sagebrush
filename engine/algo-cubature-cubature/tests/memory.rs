//! Alone in its process, because it looks at the peak memory of the process.
use sagebrush_cubature::*;

/// Peak resident memory in kB (Linux; None elsewhere).
fn peak() -> Option<u64> {
    let s = std::fs::read_to_string("/proc/self/status").ok()?;
    s.lines().find(|l| l.starts_with("VmHWM"))?.split_whitespace().nth(1)?.parse().ok()
}

#[test]
fn max_bytes_holds_for_the_starting_regions() {
    let before = peak();
    // every interior point makes about 2^20 regions of 364 bytes; max_evals does not stop it
    let control = Control { max_evals: u64::MAX, max_bytes: 1 << 20, ..Control::default() };
    for k in [1usize, 2] {
        let points = (0..20 * k).map(|i| (1 + i / 20) as f64 / (k + 1) as f64).collect();
        let o = BoxOptions { control: control.clone(), points, ..Default::default() };
        let r = integrate_box(|_, _| Err("never"), 1, &[0.; 20], &[1.; 20], &o, &|| false);
        assert_eq!(r.unwrap_err(), CubatureError::OutOfMemory);
    }
    let tri: Vec<f64> = (0..1000).flat_map(|k| { let k = k as f64; [k, 0., k + 1., 0., k, 1.] }).collect();
    let o = SimplexOptions { control: Control { max_bytes: 10_000, ..control }, s: 1 };
    assert_eq!(integrate_simplices(|_, _| Err("never"), 1, 2, &tri, &o, &|| false).unwrap_err(), CubatureError::OutOfMemory);
    if let (Some(a), Some(b)) = (before, peak()) {
        println!("peak memory grew by {} kB", b - a);
        assert!(b - a < 20_000, "{a} kB before, {b} kB after");
    }
}
