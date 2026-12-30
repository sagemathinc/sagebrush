//! Too little memory is an error value, not the end of the process (SPEC 1). Linux: needs `ulimit -v`.
#![cfg(target_os = "linux")]
use al_c_alpha_shape::*;
use std::process::Command;

fn points(kind: &str) -> Vec<[f64; 2]> {
    // Marsaglia, Xorshift RNGs (2003), section 3: the 64-bit triple 13, 7, 17
    let mut z = 1u64;
    let mut u = || {
        z ^= z << 13;
        z ^= z >> 7;
        z ^= z << 17;
        (z >> 11) as f64 / (1u64 << 53) as f64
    };
    if kind == "lattice" {
        // nearly equal radii: thousands of fractions are kept
        return (0..14400).map(|i| [(i % 120) as f64 + 1e-12 * u(), (i / 120) as f64 + 1e-12 * u()]).collect();
    }
    let mut p: Vec<[f64; 2]> = (0..if kind == "far" { 30000 } else { 60000 }).map(|_| [u(), u()]).collect();
    if kind == "far" {
        p.push([1e300, 1e300]); // coordinates of 1000 and more bits
    }
    p
}
fn work(p: &[[f64; 2]]) -> Result<(), Error> {
    let f = Filtration::new(p, &Limits::default(), &never)?;
    let k = f.critical_all_points().unwrap_or(0);
    // many regions and holes at the smaller radius
    for k in [k / 2, k] {
        f.shape_at(k, &ShapeOptions { hole_threshold: 1e-6, region_threshold: 1e-7 }, &never)?;
    }
    f.critical_alphas(&never)?;
    f.alpha_complex(&never)?;
    Ok(())
}

/// Not a test by itself: `sweep` starts this program again with a memory limit and the variable set.
#[test]
fn child() {
    if let Ok(kind) = std::env::var("ALPHA_MEMORY_CHILD") {
        let r = work(&points(&kind));
        assert!(matches!(r, Ok(()) | Err(Error::OutOfMemory)), "{r:?}");
        println!("child: {}", if r.is_ok() { "enough" } else { "refused" });
    }
}

fn sweep(kind: &str, megabytes: impl Iterator<Item = u32>) {
    let me = std::env::current_exe().unwrap();
    let (mut enough, mut refused) = (0, 0);
    for mb in megabytes {
        let o = Command::new("sh")
            .args(["-c", "ulimit -c 0; ulimit -v $(($1 * 1024)) && exec \"$0\" --exact child --nocapture --test-threads=1"])
            .arg(&me)
            .arg(mb.to_string())
            .env("ALPHA_MEMORY_CHILD", kind)
            // else glibc tries in vain to map a heap for the test thread at every allocation
            .env("MALLOC_ARENA_MAX", "1")
            .output()
            .unwrap();
        let out = String::from_utf8_lossy(&o.stdout);
        assert!(o.status.success(), "{kind}, {mb} MB: {}\n{out}{}", o.status, String::from_utf8_lossy(&o.stderr));
        enough += out.contains("child: enough") as u32;
        refused += out.contains("child: refused") as u32;
    }
    assert!(enough > 0 && refused > 5, "{kind}: enough {enough}, refused {refused}");
}
#[test]
fn little_memory_random_points() {
    sweep("square", (12..54).step_by(6).chain([400]));
}
#[test]
fn little_memory_with_a_distant_point() {
    sweep("far", [10, 12, 14, 16, 18, 22, 26, 400].into_iter());
}
#[test]
fn little_memory_near_a_lattice() {
    sweep("lattice", (8..36).step_by(4).chain([400]));
}
/// More limits; up to a minute or two on a busy machine: `cargo test --test memory -- --ignored`.
#[test]
#[ignore]
fn little_memory_every_limit() {
    sweep("square", (12..60).step_by(2).chain([400]));
    sweep("far", (10..40).step_by(2).chain([400]));
    sweep("lattice", (8..36).chain([400]));
}
