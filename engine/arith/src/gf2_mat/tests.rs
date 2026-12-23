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
    let v = a.unpack();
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
