//! measure L...: time, peak memory against `need_bytes`, and the bits of the largest coefficient.
use std::time::Instant;

fn status(key: &str) -> u64 {
    let s = std::fs::read_to_string("/proc/self/status").unwrap();
    s.lines().find(|l| l.starts_with(key)).unwrap().split_whitespace().nth(1).unwrap().parse().unwrap()
}

fn main() {
    for l in std::env::args().skip(1).map(|a| a.parse::<u64>().unwrap()) {
        let before = status("VmRSS");
        let t = Instant::now();
        let phi = ec_modpoly::modular_polynomial(l, u64::MAX, &|| false).unwrap();
        let secs = t.elapsed().as_secs_f64();
        let peak = status("VmHWM") - before;
        let bits = phi.iter().map(|c| c.bits()).max().unwrap();
        println!("l = {l}: {secs:.2} s, peak {peak} kB, need {} kB, height {bits} bits", ec_modpoly::need_bytes(l).unwrap() / 1024);
    }
}
