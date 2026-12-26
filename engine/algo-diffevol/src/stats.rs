//! Sums in NumPy's order, and the end test.

/// The sum, in the order of NumPy's pairwise summation.
pub(crate) fn sum(a: &[f64], g: &impl Fn(f64) -> f64) -> f64 {
    let n = a.len();
    if n < 8 {
        // NumPy starts from -0.0; only the sign of a zero depends on it
        return a.iter().fold(0.0, |s, &x| s + g(x));
    }
    if n <= 128 {
        let mut r = [0.0; 8];
        for (r, &x) in r.iter_mut().zip(a) {
            *r = g(x);
        }
        let mut rest = a[8..].chunks_exact(8);
        for c in &mut rest {
            for (r, &x) in r.iter_mut().zip(c) {
                *r += g(x);
            }
        }
        let s = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
        return rest.remainder().iter().fold(s, |s, &x| s + g(x));
    }
    let half = n / 2 - n / 2 % 8;
    sum(&a[..half], g) + sum(&a[half..], g)
}

/// The mean and the standard deviation divided by `scale`, a power of two near the largest value; None if one is infinite.
struct Spread {
    mean: f64,
    std: f64,
    scale: f64,
}

fn spread(e: &[f64]) -> Option<Spread> {
    let top = e.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if top == f64::INFINITY || e.is_empty() {
        return None;
    }
    // powers of two: exact, so nothing changes where nothing over- or underflows. The scaled energies are at most 2^400 and
    // deviations of the size of their rounding errors at least 2^-453, so that the squares are ordinary numbers
    let scale = if top >= 2f64.powi(400) {
        2f64.powi(700)
    } else if top != 0.0 && top <= 2f64.powi(-400) {
        2f64.powi(-700)
    } else {
        1.0
    };
    if e.iter().all(|&x| x == e[0]) {
        return Some(Spread { mean: e[0] / scale, std: 0.0, scale });
    }
    let n = e.len() as f64;
    let mean = sum(e, &|x| x / scale) / n;
    let std = (sum(e, &|x| (x / scale - mean) * (x / scale - mean)) / n).sqrt();
    Some(Spread { mean, std, scale })
}

pub(crate) fn converged(e: &[f64], tol: f64, atol: f64) -> bool {
    match spread(e) {
        None => false,
        Some(s) => {
            let scaled = atol / s.scale;
            // a negative tolerance stays one if the scaling makes it vanish
            let scaled = if atol < 0.0 { scaled.min(-f64::from_bits(1)) } else { scaled };
            s.std <= scaled + tol * s.mean.abs()
        }
    }
}

/// The measure given to `Problem::generation`.
pub(crate) fn convergence(e: &[f64], tol: f64) -> f64 {
    match spread(e) {
        None => tol / f64::INFINITY,
        Some(s) => tol / (s.std / (s.mean.abs() + f64::EPSILON / s.scale) + f64::EPSILON),
    }
}

#[cfg(test)]
mod tests {
    /// numpy.sum (2.5.1) of the same numbers: the blocks of 128 and the halves, to the bit.
    #[test]
    fn sums_in_numpys_order() {
        let known: [(usize, u64); 9] = [(7, 0x4056c88fd469ef62), (8, 0x405b4de529bf44b6), (100, 0x409e8af47f0546d9), (128, 0x40a3315ecb951a19), (129, 0x40a33f9852c60036), (136, 0x40a3c04ab838527e), (200, 0x40b07902ff6a53e6), (300, 0x40bb3d45e9be315a), (1000, 0x40d84e6fecf906c0)];
        for (n, want) in known {
            let x: Vec<f64> = (0..n).map(|i| ((i * 7919) % 1000 + 1) as f64 / ((i * 31) % 97 + 1) as f64).collect();
            assert_eq!(super::sum(&x, &|x| x).to_bits(), want, "{n}");
        }
    }
}
