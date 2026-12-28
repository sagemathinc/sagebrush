//! A Stop inside a dense product on one thread ends the call: its loop
//! leaves off when the Stop is requested, and what it has then (a product
//! with terms missing, even 0) is never the answer.  In its own test
//! binary: the Stop request is the process's.
use sagebrush_mpoly::{call, QPoly};
use std::time::Duration;

#[test]
fn a_dense_product_stopped_on_one_thread_is_no_answer() {
    std::env::set_var("SAGEBRUSH_THREADS", "1");
    let poly = |step: usize| {
        let text = (0..6000).map(|i| format!("{},0:{}", step * i, i % 7 + 1)).collect::<Vec<_>>().join(";");
        QPoly::from_text(2, &text).unwrap().to_bytes()
    };
    let (f, g) = (poly(6000), poly(1));
    let product = || call("mul", &[&f, &g]);
    let whole = product().unwrap();
    assert_eq!(QPoly::from_bytes(&whole[0]).unwrap().num.len(), 36_000_000);
    let mut stopped = 0;
    for ms in (0..200).step_by(10) {
        let stopper = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(ms));
            sagebrush_interrupt::request();
        });
        let r = sagebrush_interrupt::catch(product);
        stopper.join().unwrap();
        sagebrush_interrupt::clear();
        match r {
            Err(_) => stopped += 1,
            Ok(r) => assert!(r.unwrap() == whole, "a Stop after {} ms: a product with terms missing", ms),
        }
    }
    assert!(stopped > 0);
}
