//! Eigenvalues of a symmetric tridiagonal matrix in binary64, used only as starting values.

use crate::Error;

/// sweeps allowed per eigenvalue, on average (about 1.7 are needed)
pub(crate) const LIMIT: usize = 40;

/// The rotations of Golub and Welsch (1969), section 3, (3.3), with the shift from the last 2 x 2 block, without the vector z:
/// the weights are not taken from it. `d`: diagonal, `e`: off-diagonal (e[i] between i and i+1), an entry of e below
/// `tiny` counts as 0.
/// On return d is ascending. `limit`: sweeps per eigenvalue on average.
pub(crate) fn eigenvalues(d: &mut [f64], e: &mut [f64], tiny: f64, limit: usize, stop: &mut dyn FnMut() -> bool) -> Result<(), Error> {
    let n = d.len();
    let mut left = limit.saturating_mul(n);
    let mut m = n.saturating_sub(1);
    while m > 0 {
        // the unreduced block l..=m at the bottom
        let mut l = m;
        while l > 0 {
            let small = 1.0e-16 * (d[l - 1].abs() + d[l].abs()) + tiny;
            if e[l - 1].abs() <= small {
                e[l - 1] = 0.0;
                break;
            }
            l -= 1;
        }
        if l == m {
            m -= 1;
            continue;
        }
        if stop() {
            return Err(Error::Cancelled);
        }
        if left == 0 {
            return Err(Error::NoConvergence);
        }
        left -= 1;
        let b = e[m - 1];
        let h = (d[m - 1] - d[m]) * 0.5;
        let r = (h * h + b * b).sqrt();
        let shift = d[m] - b * (b / (h + if h < 0.0 { -r } else { r }));
        let (mut x, mut z) = (d[l] - shift, e[l]);
        for k in l..m {
            let r = (x * x + z * z).sqrt();
            let (c, s) = if r > 0.0 { (x / r, z / r) } else { (1.0, 0.0) };
            if k > l {
                e[k - 1] = r;
            }
            let b = e[k];
            let u = s * (d[k + 1] - d[k]) + 2.0 * c * b;
            let v = s * u;
            d[k] += v;
            d[k + 1] -= v;
            x = c * u - b;
            e[k] = x;
            if k + 1 < m {
                z = s * e[k + 1];
                e[k + 1] *= c;
            }
        }
    }
    d.sort_unstable_by(f64::total_cmp);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_eigenvalues_and_the_limit() {
        // 2 cos(k pi / (n+1))
        let n = 50;
        let run = |limit| {
            let (mut d, mut e) = (vec![0.0; n], vec![1.0; n - 1]);
            let mut asked = 0;
            let r = eigenvalues(&mut d, &mut e, 1e-18, limit, &mut || {
                asked += 1;
                false
            });
            (r, d, asked)
        };
        let (r, d, asked) = run(LIMIT);
        assert_eq!(r, Ok(()));
        for (k, x) in d.iter().enumerate() {
            let t = (n - k) as f64 * std::f64::consts::PI / (n + 1) as f64;
            assert!((x - 2.0 * t.cos()).abs() < 1e-14);
        }
        println!("{asked}");
        assert!(asked > n && asked < 3 * n, "{asked}");
        assert_eq!(run(1).0, Err(Error::NoConvergence));
        // a diagonal matrix needs no sweep; zeros everywhere do no harm
        let (mut d, mut e) = ([3.0, 1.0, 0.0], [0.0, 0.0]);
        assert_eq!(eigenvalues(&mut d, &mut e, 1e-18, 0, &mut || true), Ok(()));
        assert_eq!(d, [0.0, 1.0, 3.0]);
        let (mut d, mut e) = ([0.0, 0.0], [1.0]);
        assert_eq!(eigenvalues(&mut d, &mut e, 1e-18, LIMIT, &mut || false), Ok(()));
        assert!((d[0] + 1.0).abs() < 1e-15 && (d[1] - 1.0).abs() < 1e-15);
    }
}
