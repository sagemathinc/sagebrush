//! Test-only adapter. Each input row is kind, backend, m, n, nrhs, A, B.
//! Matrices are dense column-major on the wire; the kernels see padded columns.
use std::io::{self, BufRead};

use sagebrush_nd::chol::{potrf, potrf_work_len, potrs, potrs_work_len};
use sagebrush_nd::cond::{cond_work_len, gecon, pocon};
use sagebrush_nd::gemm::Kernel;
use sagebrush_nd::qr::{geqrf, orgqr, ormqr, qr_work_len};
use sagebrush_nd::lu::{getrf, getrf_work_len, getrs, getrs_work_len};
use sagebrush_nd::solve::{solve, solve_work_len, Mode, Status};

fn read_matrix(fields: &mut std::str::SplitWhitespace<'_>, rows: usize, cols: usize) -> Vec<f64> {
    let mut data = vec![f64::NAN; (rows + 1) * cols];
    for col in data.chunks_exact_mut(rows + 1) {
        for value in &mut col[..rows] {
            *value = fields.next().unwrap().parse().unwrap();
        }
    }
    data
}

fn write_matrix(data: &[f64], rows: usize) {
    for col in data.chunks_exact(rows + 1) {
        assert!(col[rows].is_nan(), "column padding was overwritten");
        for value in &col[..rows] {
            print!(" {value:.17e}");
        }
    }
}

/// A = QR: prints the kernel, tau, the factored A, Q (m x m) and Q'B.
fn qr(kernel: Kernel, m: usize, n: usize, nrhs: usize, a: &mut [f64], b: &mut [f64]) {
    let (ld, k) = (m + 1, m.min(n));
    let mut tau = vec![f64::NAN; k];
    let mut q = vec![f64::NAN; ld * m];
    let mut work = vec![f64::NAN; qr_work_len(m, m.max(n).max(nrhs)).unwrap()];
    assert!(geqrf(kernel, a, m, n, ld, &mut tau, &mut work).unwrap());
    orgqr(kernel, a, m, k, ld, &tau, &mut q, m, ld, &mut work).unwrap();
    ormqr(kernel, true, a, m, k, ld, &tau, b, nrhs, ld, &mut work).unwrap();
    print!("{}", kernel.name());
    for t in tau {
        print!(" {t:.17e}");
    }
    write_matrix(a, m);
    write_matrix(&q, m);
    write_matrix(b, m);
    println!();
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut fields = line.split_whitespace();
        let kind = fields.next().unwrap();
        let chol = match kind {
            "chol" => true,
            "qr" => false,
            "lu" => false,
            kind => panic!("unknown factorization {kind}"),
        };
        let kernel = match fields.next().unwrap() {
            "scalar" => Kernel::Scalar,
            "native" => Kernel::selected(),
            backend => panic!("unknown backend {backend}"),
        };
        let m: usize = fields.next().unwrap().parse().unwrap();
        let n: usize = fields.next().unwrap().parse().unwrap();
        let nrhs: usize = fields.next().unwrap().parse().unwrap();
        let (lda, ldb) = (m + 1, m + 1);
        let mut a = read_matrix(&mut fields, m, n);
        let mut b = read_matrix(&mut fields, m, nrhs);
        assert!(fields.next().is_none());
        if kind == "qr" {
            qr(kernel, m, n, nrhs, &mut a, &mut b);
            continue;
        }

        let anorm = (0..n)
            .map(|j| {
                (0..m)
                    .map(|i| {
                        let k = if chol && i > j { j + i * lda } else { i + j * lda };
                        a[k].abs()
                    })
                    .sum::<f64>()
            })
            .fold(0.0_f64, |best, x| best.max(x));
        let mut factor = a.clone();
        let mut pivots = vec![0; m.min(n)];
        let (info, rcond) = if chol {
            assert_eq!(m, n);
            let mut work = vec![0.0; potrf_work_len(n).unwrap()];
            let info = potrf(kernel, &mut factor, n, lda, &mut work).unwrap();
            let mut rcond = f64::NAN;
            if info.is_none() {
                work.resize(potrs_work_len(n, nrhs).unwrap(), 0.0);
                potrs(kernel, &factor, n, lda, &mut b, nrhs, ldb, &mut work).unwrap();
                work.resize(cond_work_len(n).unwrap(), 0.0);
                rcond = pocon(&factor, n, lda, anorm, &mut work);
            }
            pivots.clear();
            (info, rcond)
        } else {
            let mut work = vec![0.0; getrf_work_len(m, n).unwrap()];
            let info = getrf(kernel, &mut factor, m, n, lda, &mut pivots, &mut work).unwrap();
            let mut rcond = f64::NAN;
            if m == n {
                if let Some(pivot) = info {
                    work.resize(solve_work_len(Mode::Matlab, n, nrhs).unwrap(), 0.0);
                    let report = solve(
                        kernel, Mode::Matlab, &mut a, n, lda, &mut b, nrhs, ldb,
                        &mut vec![0; n], &mut work,
                    ).unwrap();
                    assert_eq!(report.status, Status::Singular(pivot));
                    rcond = report.rcond;
                } else {
                    work.resize(getrs_work_len(n, nrhs).unwrap(), 0.0);
                    getrs(kernel, &factor, n, lda, &pivots, &mut b, nrhs, ldb, &mut work).unwrap();
                    work.resize(cond_work_len(n).unwrap(), 0.0);
                    rcond = gecon(&factor, n, lda, anorm, &mut work);
                }
            }
            (info, rcond)
        };

        print!("{} {} {rcond:.17e}", kernel.name(), info.map_or(0, |i| i + 1));
        for p in pivots {
            print!(" {p}");
        }
        write_matrix(&factor, m);
        write_matrix(&b, m);
        println!();
    }
}
