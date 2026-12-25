//! Native QR timing (advisory): dgeqrf alone ("r") and with Q formed ("reduced": dgeqrf + dorgqr) on a seeded
//! m x n matrix, one thread; best and median of the samples (the copy into the work buffers is not timed), the
//! residual ||A - QR|| / (n eps ||A||) first (Frobenius).
//!   cargo run --release -p sagebrush-nd --example qr_bench -- 32,512,4096x32 5 [selected|scalar]
use sagebrush_nd::gemm::Kernel;
use sagebrush_nd::qr::{geqrf, orgqr, qr_work_len};
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let sizes = args.get(1).map_or("512", |s| s);
    let reps: usize = args.get(2).map_or(5, |s| s.parse().unwrap());
    let kern = if args.get(3).map(String::as_str) == Some("scalar") { Kernel::Scalar } else { Kernel::selected() };
    for size in sizes.split(',') {
        let (m, n) = size.split_once('x').unwrap_or((size, size));
        let (m, n): (usize, usize) = (m.parse().unwrap(), n.parse().unwrap());
        let k = m.min(n);
        let mut s = 777u32 + n as u32;
        let a0: Vec<f64> = (0..m * n)
            .map(|_| {
                s = s.wrapping_mul(1103515245).wrapping_add(12345);
                f64::from(s) / 4294967296.0 - 0.5
            })
            .collect();
        let (mut a, mut tau, mut q) = (a0.clone(), vec![0.0; k], vec![0.0; m * k]);
        let mut work = vec![0.0; qr_work_len(m, n).unwrap()];
        let (mut r, mut reduced) = (vec![], vec![]);
        for i in 0..=reps {
            a.copy_from_slice(&a0);
            let t = Instant::now();
            assert!(geqrf(kern, &mut a, m, n, m, &mut tau, &mut work).unwrap());
            let tr = t.elapsed().as_secs_f64() * 1e3;
            orgqr(kern, &a, m, k, m, &tau, &mut q, k, m, &mut work).unwrap();
            if i > 0 {
                r.push(tr);
                reduced.push(t.elapsed().as_secs_f64() * 1e3);
            }
        }
        let (mut e, mut an) = (0.0, 0.0);
        for j in 0..n {
            let mut c = a0[j * m..(j + 1) * m].to_vec();
            an += c.iter().map(|x| x * x).sum::<f64>();
            for p in 0..k.min(j + 1) {
                c.iter_mut().zip(&q[p * m..(p + 1) * m]).for_each(|(x, y)| *x -= a[p + j * m] * y);
            }
            e += c.iter().map(|x| x * x).sum::<f64>();
        }
        let res = (e / an).sqrt() / (n as f64 * f64::EPSILON);
        assert!(res < 10.0, "residual {res}");
        r.sort_by(f64::total_cmp);
        reduced.sort_by(f64::total_cmp);
        println!("{m}x{n} {}: r best {:.4} median {:.4} ms; reduced best {:.4} median {:.4} ms; residual {res:.3}", kern.name(), r[0], r[reps / 2], reduced[0], reduced[reps / 2]);
    }
}
