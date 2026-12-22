use super::*;
use crate::cost::tallied;

struct Rng(u64);

impl Rng {
    fn bits(&mut self, len: usize, mask: u64) -> Vec<u8> {
        (0..len)
            .map(|_| {
                self.0 ^= self.0 << 13;
                self.0 ^= self.0 >> 7;
                self.0 ^= self.0 << 17;
                u8::from(self.0 & mask == 0)
            })
            .collect()
    }
}

fn pack(m: usize, n: usize, v: &[u8]) -> Mat {
    Mat::pack(m, n, |i| v[i] as u64)
}

fn check_padding(a: &Mat) {
    if a.cols % 64 != 0 {
        for row in a.data.chunks_exact(a.stride) {
            assert_eq!(row[a.stride - 1] >> (a.cols % 64), 0);
        }
    }
}

#[test]
fn unpacked_grid() {
    let mut rng = Rng(0x4d34_524d_0031);
    let sizes = [0, 1, 2, 63, 64, 65, 127, 128, 129, 300];
    for mask in [1, 31] {
        for m in sizes {
            for k in sizes {
                for n in sizes {
                    let x = rng.bits(m * k, mask);
                    let y = rng.bits(k * n, mask);
                    let mut want = vec![0u8; m * n];
                    for i in 0..m {
                        for h in 0..k {
                            for j in 0..n {
                                want[i * n + j] ^= x[i * k + h] & y[h * n + j];
                            }
                        }
                    }
                    let (a, b) = (pack(m, k, &x), pack(k, n, &y));
                    let c = a.mul_m4rm(&b);
                    for mat in [&a, &b, &c] {
                        check_padding(mat);
                    }
                    assert_eq!((c.rows, c.cols), (m, n));
                    assert_eq!(c, a.mul_naive(&b), "{m} {k} {n} mask {mask}");
                    assert!(c.unpack().iter().copied().eq(want.into_iter().map(u64::from)), "{m} {k} {n} mask {mask}");
                }
            }
        }
    }
}

fn mv(a: &[u8], x: &[u8]) -> Vec<u8> {
    a.chunks_exact(x.len()).map(|r| r.iter().zip(x).fold(0, |s, (a, b)| s ^ (a & b))).collect()
}

#[test]
fn freivalds() {
    let mut rng = Rng(0x9811_5348_6538);
    for n in [63, 129, 512, 1025, 2048] {
        let a = rng.bits(n * n, 1);
        let b = rng.bits(n * n, 1);
        let c = pack(n, n, &a).mul_m4rm(&pack(n, n, &b));
        check_padding(&c);
        let ab: Vec<_> = c.unpack().into_iter().map(|v| v as u8).collect();
        for _ in 0..30 {
            let x = rng.bits(n, 1);
            assert_eq!(mv(&a, &mv(&b, &x)), mv(&ab, &x), "n={n}");
        }
    }
}

fn transpose(a: &Mat) -> Mat {
    let v = a.clone().unpack();
    Mat::pack(a.cols, a.rows, |i| v[i % a.rows * a.cols + i / a.rows])
}

#[test]
fn identities() {
    let mut rng = Rng(0x1534_8fa6_aa23);
    let mut matrix = |m, n| pack(m, n, &rng.bits(m * n, 1));
    let (a, b, c) = (matrix(131, 255), matrix(255, 129), matrix(129, 1031));
    let ab = a.mul_m4rm(&b);
    assert_eq!(transpose(&ab), transpose(&b).mul_m4rm(&transpose(&a)));
    assert_eq!(ab.mul_m4rm(&c), a.mul_m4rm(&b.mul_m4rm(&c)));
    let id = Mat::pack(255, 255, |i| u64::from(i / 255 == i % 255));
    assert_eq!(a.mul_m4rm(&id), a);
}

#[test]
fn allowance_meter_and_stop() {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    let a = Mat::pack(512, 512, |_| 1);
    let words = scratch(512, 512);
    let base = 3 * 512 * 8;
    assert_eq!(product_words(512, 512, 512, words as u64), Some(base + words));
    assert_eq!(product_words(512, 512, 512, words as u64 - 1), Some(base));
    assert_eq!(product_words(usize::MAX, 65, 1, 0), None);
    let before = tallied();
    let c = a.mul(&a, 0);
    let mid = tallied();
    assert_eq!(mid.get(Family::ModArith) - before.get(Family::ModArith), 512 * 512 * 8);
    assert_eq!(c, a.mul(&a, words as u64));
    let end = tallied();
    // k=6, 85 full tables, then 2 bits. Every lookup XORs 8 words.
    assert_eq!(end.get(Family::ModArith) - mid.get(Family::ModArith), (85 * 63 + 3 + 86 * 512) * 8);
    assert!(end.get(Family::Move) - mid.get(Family::Move) >= (words + 512 * 8) as u64);
    for allowance in [0, words as u64] {
        let flag = Arc::new(AtomicBool::new(false));
        sagebrush_interrupt::with_session_stop(flag.clone(), || {
            flag.store(true, Ordering::Relaxed);
            assert!(sagebrush_interrupt::catch(|| a.mul(&a, allowance)).is_err());
        });
    }
}

const ALLOWANCE: u64 = 1 << 24;

fn duplicate(a: &Mat) -> Mat {
    Mat::from_words(a.rows, a.cols, a.data.clone()).unwrap()
}

#[test]
fn echelon_grid() {
    use crate::{nmod::Modulus, nmod_mat};
    let mut rng = Rng(0x1a71_9b4d_561e);
    let sizes = [0, 1, 2, 63, 64, 65, 127, 128, 129, 300];
    for m in sizes {
        for n in sizes {
            for trial in 0..20 {
                let mut a = match trial % 4 {
                    0 => pack(m, n, &rng.bits(m * n, 1)),
                    1 => pack(m, n, &rng.bits(m * n, 31)),
                    2 => {
                        let r = (trial + 1) * m.min(n) / 20;
                        pack(m, r, &rng.bits(m * r, 1)).mul_naive(&pack(r, n, &rng.bits(r * n, 1)))
                    }
                    _ => {
                        let mut v = rng.bits(m * n, 1);
                        if m >= 2 {
                            v.copy_within(0..n, n);
                            v[(m - 1) * n..].fill(0);
                        }
                        pack(m, n, &v)
                    }
                };
                let mut reference = nmod_mat::Mat { rows: m, cols: n, m: Modulus::new(2), d: a.clone().unpack() };
                let mut forward = duplicate(&a);
                let allowance = if trial < 4 { 0 } else { ALLOWANCE };
                let mut ordinary = nmod_mat::Mat { rows: m, cols: n, m: Modulus::new(2), d: reference.d.clone() };
                assert_eq!(forward.echelon(false, allowance), ordinary.echelon(false, true).0);
                assert_eq!(forward.unpack(), ordinary.d, "ordinary {m}x{n} trial {trial}");
                let (piv, det) = reference.echelon(true, true);
                assert_eq!(det, 1);
                assert_eq!(a.echelon(true, allowance), piv);
                check_padding(&a);
                assert_eq!(a.unpack(), reference.d, "reduced {m}x{n} trial {trial}");
            }
        }
    }
}

#[test]
fn panel_boundary_and_swap() {
    // Width five puts columns 63 and 64 in one panel. Exercise both
    // halves of its key in a trailing row and force an initial swap.
    let mut a = Mat::pack(128, 129, |i| {
        let (r, c) = (i / 129, i % 129);
        u64::from(matches!((r, c), (0, 64) | (1, 63) | (2, 63 | 64 | 128)))
    });
    assert_eq!(a.echelon(true, ALLOWANCE), [63, 64, 128]);
    assert_eq!(a.data[..9], [1 << 63, 0, 0, 0, 1, 0, 0, 0, 1]);
    assert_eq!(table_words(128, 129, 0), 0);
    assert!(table_words(128, 129, 95) <= 95);
}

#[test]
fn echelon_certificates() {
    let mut rng = Rng(0x18fc_7f11_c87b);
    for n in [65, 300, 1025, 2048] {
        let rank = n / 2;
        let mut l = rng.bits(n * rank, 1);
        let mut u = rng.bits(rank * n, 1);
        for i in 0..rank {
            l[i * rank + i..(i + 1) * rank].fill(0);
            l[i * rank + i] = 1;
            u[i * n..i * n + i].fill(0);
            u[i * n + i] = 1;
        }
        l[..rank].fill(0);
        l[(n - 1) * rank..].fill(0);
        l[(n - 1) * rank] = 1;
        let a = pack(n, rank, &l).mul(&pack(rank, n, &u), ALLOWANCE);
        let mut r = duplicate(&a);
        let piv = r.echelon(true, ALLOWANCE);
        assert_eq!(piv.len(), rank);
        assert_eq!(a.transpose().echelon(false, ALLOWANCE).len(), rank);
        check_padding(&r);
        for (i, row) in a.data.chunks_exact(a.stride).enumerate() {
            let mut rem = row.to_vec();
            for (j, &c) in piv.iter().enumerate() {
                assert_eq!((r.data[i * r.stride + c / 64] >> (c % 64)) & 1, u64::from(i == j));
                if rem[c / 64] & (1 << (c % 64)) != 0 {
                    for (x, y) in rem.iter_mut().zip(&r.data[j * r.stride..]) {
                        *x ^= y;
                    }
                }
            }
            assert!(rem.iter().all(|&x| x == 0));
        }
        let mut e = duplicate(&a);
        let (perm, lower, profile) = e.ple();
        assert_eq!(profile, piv);
        let product = lower.mul(&e, ALLOWANCE);
        for (i, &j) in perm.iter().enumerate() {
            assert_eq!(product.data[i * a.stride..(i + 1) * a.stride], a.data[j * a.stride..(j + 1) * a.stride]);
        }
        let mut basis = r.kernel(rank, ALLOWANCE).unwrap();
        check_padding(&basis);
        assert_eq!(basis.rows, n - rank);
        assert!(a.mul(&basis.transpose(), ALLOWANCE).data.iter().all(|&x| x == 0));
        assert_eq!(basis.echelon(false, ALLOWANCE).len(), n - rank);
        let mut b = a.mul(&pack(n, 67, &rng.bits(n * 67, 1)), ALLOWANCE);
        let x = a.solve(Some(&b), ALLOWANCE).unwrap();
        check_padding(&x);
        assert_eq!(a.mul(&x, ALLOWANCE), b);
        b.data[0] ^= 1;
        assert!(a.solve(Some(&b), ALLOWANCE).is_none());
        assert!(a.solve(None, ALLOWANCE).is_none());
        let mut triangle = rng.bits(n * n, 1);
        for i in 0..n {
            triangle[i * n..i * n + i].fill(0);
            triangle[i * n + i] = 1;
        }
        let t = pack(n, n, &triangle);
        let f = t.mul(&t.transpose(), ALLOWANCE);
        let inv = f.solve(None, ALLOWANCE).unwrap();
        check_padding(&inv);
        assert_eq!(f.mul(&inv, ALLOWANCE), Mat::pack(n, n, |i| u64::from(i / n == i % n)));
    }
}

#[test]
fn echelon_meter_and_stop() {
    use std::sync::{atomic::AtomicBool, Arc};
    let mut rng = Rng(0x51dd_5392);
    let a = pack(512, 513, &rng.bits(512 * 513, 1));
    for allowance in [0, ALLOWANCE] {
        let mut b = duplicate(&a);
        let before = tallied();
        b.echelon(true, allowance);
        let end = tallied();
        for family in [Family::Move, Family::ModArith] {
            assert!(end.get(family) > before.get(family));
        }
        let mut b = duplicate(&a);
        let flag = Arc::new(AtomicBool::new(false));
        sagebrush_interrupt::with_session_stop(flag.clone(), || {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
            assert!(sagebrush_interrupt::catch(|| b.echelon(true, allowance)).is_err());
        });
    }
}
